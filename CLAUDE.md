# Activepieces — Daprize Integration

Fork of Activepieces (v0.78.0) with modifications to route flow execution through an external Dapr workflow orchestrator instead of the built-in BullMQ job queue. The AP UI, flow editor, piece ecosystem, and all non-execution paths remain unchanged.

## Branch

`100-daprize` — based on upstream `main` at commit `32620906c3` (v0.78.0)

## What Changed (vs Upstream AP)

### New Files (3)

| File | Purpose |
|------|---------|
| `packages/server/api/src/app/flows/flow-run/dapr-executor.ts` | Fire-and-forget dispatcher: sends flow execution to the Dapr workflow orchestrator |
| `packages/server/api/src/app/flows/flow-run/dapr-callback-controller.ts` | Callback endpoints for orchestrator to report completion, step progress, and pause state |
| `packages/server/api/src/app/app-connection/dapr-connection-controller.ts` | Decrypt endpoint for orchestrator/function-router to fetch raw connection credentials |

### Modified Files (4)

| File | Change |
|------|--------|
| `packages/server/api/src/app/app.ts` | Registers the two Dapr controllers under `/v1/dapr` prefix |
| `packages/server/api/src/app/flows/flow-run/flow-run-service.ts` | `addToQueue()` checks `AP_EXECUTION_ENGINE` env var; if `"dapr"`, dispatches via `executeFlowViaDapr()` instead of BullMQ |
| `packages/server/api/src/app/helper/system-validator.ts` | Adds validators for `EXECUTION_ENGINE` and `WORKFLOW_ORCHESTRATOR_URL` |
| `packages/server/shared/src/lib/system-props.ts` | Adds `EXECUTION_ENGINE` and `WORKFLOW_ORCHESTRATOR_URL` to `AppSystemProp` enum |

### Configuration File (1)

| File | Purpose |
|------|---------|
| `devspace.yaml` | DevSpace dev config: replaces Helm-deployed AP pod with source-built dev container |

### No Other Changes

Everything else — the AP frontend, flow editor, piece framework, triggers, webhooks, BullMQ worker, database migrations, and all 600+ community pieces — is untouched upstream code.

## Architecture

```
                    ┌───────────────────────────────────┐
                    │     Activepieces (this repo)       │
                    │                                     │
  User creates      │  Flow Editor → Flow CRUD → DB      │
  flow in AP UI     │                                     │
                    │  "Run" clicked or webhook fires     │
                    │         │                           │
                    │         ▼                           │
                    │  flow-run-service.addToQueue()      │
                    │         │                           │
                    │    ┌────┴────┐                      │
                    │    │ Engine? │                      │
                    │    └────┬────┘                      │
                    │   bullmq │ dapr                     │
                    │    │     │                          │
                    │    ▼     ▼                          │
                    │  BullMQ  dapr-executor.ts ──────────┼──▶ POST /api/v2/ap-workflows
                    │  (stock) (fire & forget)            │    (workflow-orchestrator)
                    │                                     │
                    │  ◀── POST /v1/dapr/flow-run-callback│◀── Orchestrator calls back
                    │  ◀── POST /v1/dapr/flow-run-step-update│  with status + step outputs
                    │  ◀── POST /v1/dapr/connections/decrypt │  Function-router decrypts creds
                    └───────────────────────────────────┘

                    ┌───────────────────────────────────┐
                    │  workflow-orchestrator (Python)     │
                    │  (separate repo: workflow-builder)  │
                    │                                     │
                    │  ap_workflow.py                     │
                    │    - Walks AP linked-list flow      │
                    │    - PIECE → fn-activepieces        │
                    │    - CODE → fn-activepieces         │
                    │    - ROUTER → inline branching      │
                    │    - LOOP → inline iteration        │
                    │    - DELAY → Dapr timer             │
                    │    - WEBHOOK → Dapr external event  │
                    │    - Callbacks via activities        │
                    └──────────┬────────────────────────┘
                               │
                    ┌──────────▼────────────────────────┐
                    │  function-router → fn-activepieces │
                    │  (25 AP pieces pre-installed)       │
                    │  Executes piece actions with        │
                    │  decrypted credentials              │
                    └───────────────────────────────────┘
```

## Execution Flow

### Normal Flow Run (Dapr path)

1. User triggers flow (manual, webhook, or schedule)
2. `flow-run-service.ts` calls `addToQueue()` → checks `EXECUTION_ENGINE === 'dapr'`
3. `dapr-executor.ts` → `executeFlowViaDapr()`:
   - Serializes full `FlowVersion` (trigger + action chain)
   - Builds callback URL: `{AP_INTERNAL_URL}/api/v1/dapr/flow-run-callback`
   - POSTs to `{AP_WORKFLOW_ORCHESTRATOR_URL}/api/v2/ap-workflows`
   - Returns immediately (fire-and-forget)
4. Orchestrator's `ap_workflow.py` walks the flow:
   - Each PIECE/CODE step → `execute_action` activity → function-router → fn-activepieces
   - ROUTER/LOOP → deterministic inline logic (no I/O)
   - DELAY → `ctx.create_timer(timedelta(seconds=N))`
   - WEBHOOK → `ctx.wait_for_external_event('resume-{requestId}')`
5. Per-step progress: orchestrator → `send_ap_step_update` activity → `POST /v1/dapr/flow-run-step-update`
6. Completion: orchestrator → `send_ap_callback` activity → `POST /v1/dapr/flow-run-callback`
7. AP updates `flow_run` table with status + step outputs, triggers side effects

### Pause/Resume (DELAY or WEBHOOK)

1. Piece action calls `ctx.run.pause()` in fn-activepieces
2. fn-activepieces captures pause metadata (type, resumeDateTime, requestId)
3. For DELAY: computes `delaySeconds` server-side (avoids datetime in Dapr workflow)
4. Orchestrator receives pause in activity result
5. Sends `PAUSED` status callback to AP (includes `daprInstanceId`)
6. Dapr waits: timer for DELAY, external event for WEBHOOK
7. On resume: AP calls `dapr-executor.ts` → `resumeFlowViaDapr()` → raises external event
8. Dapr workflow continues from where it paused

### Credential Resolution

1. Orchestrator sends `connection_external_id` + `ap_project_id` + `ap_platform_id` to function-router
2. Function-router calls `POST /v1/dapr/connections/decrypt` on AP
3. AP decrypts connection value (AES-256-GCM) and returns raw `AppConnectionValue`
4. Function-router passes `credentials_raw` to fn-activepieces
5. fn-activepieces injects into `ActionContext.auth`

## Dapr-Specific Files Detail

### dapr-executor.ts

```
Location: packages/server/api/src/app/flows/flow-run/dapr-executor.ts
```

- `executeFlowViaDapr(flowRunId, projectId, flowVersion, triggerPayload, callbackUrl, executionType)` — main dispatcher
- `resumeFlowViaDapr(daprInstanceId, eventName, eventData)` — raises external event on paused workflow
- `buildCallbackUrl()` — uses `AP_INTERNAL_URL` (cluster-internal, no SSL) with fallback to `AP_FRONTEND_URL`
- `serializeFlowVersion(flowVersion)` — converts FlowVersion to plain JSON for transmission

### dapr-callback-controller.ts

```
Location: packages/server/api/src/app/flows/flow-run/dapr-callback-controller.ts
Prefix: /v1/dapr
```

- `POST /flow-run-callback` — receives final status (SUCCEEDED, FAILED, PAUSED, etc.) + step outputs
  - Updates `flow_run` table status
  - Saves step outputs as logs file via `fileService.save()`
  - Stores `pauseMetadata` with `daprInstanceId` for resume
  - Triggers side effects on terminal status (notifications, webhook responses)
- `POST /flow-run-step-update` — receives per-step progress during execution
  - Updates individual step output in the logs file
  - Enables live run viewer in AP UI

Both endpoints use public security (no auth) — internal service-to-service only.

### dapr-connection-controller.ts

```
Location: packages/server/api/src/app/app-connection/dapr-connection-controller.ts
Prefix: /v1/dapr
```

- `POST /connections/decrypt` — decrypts and returns connection value
  - Takes: `externalId`, `projectId`, `platformId`
  - Returns: `{ id, externalId, type, pieceName, value }` (value is decrypted)
  - Used by function-router to get raw credentials for piece execution

Public security (no auth) — internal service-to-service only.

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `AP_EXECUTION_ENGINE` | `"dapr"` to use Dapr orchestrator, anything else for BullMQ | `"bullmq"` (stock) |
| `AP_WORKFLOW_ORCHESTRATOR_URL` | URL of the workflow-orchestrator service | Required when engine=dapr |
| `AP_INTERNAL_URL` | Cluster-internal URL for callbacks (no SSL) | Falls back to `AP_FRONTEND_URL` |

All other AP env vars (DB, Redis, frontend URL, etc.) remain unchanged from stock AP.

## Development Setup (DevSpace)

```bash
# Prerequisites: AP Helm chart already deployed in `activepieces` namespace
# DevSpace replaces the Helm-deployed AP container with a dev build from source

cd ~/repos/PittampalliOrg/activepieces/100-daprize
devspace dev
```

**What DevSpace does:**
- Replaces the Helm-deployed `activepieces` container with `nodejs-22-devspace:latest`
- Syncs source code (excluding `packages/pieces/` community dir — too large, 600+ pieces)
- Selectively syncs: `framework`, `common`, `custom`, `facebook-leads`, `intercom`, `slack`, `square` pieces
- Installs deps via `bun install --frozen-lockfile`
- Runs `npx concurrently "npx nx serve server-api" "npx nx serve engine"`
- Port-forwards: `localhost:3333 → container:3000`
- SSH on port 2224

**Dev user:** `dev@ap.com` / `12345678` (auto-seeded in dev mode)

**DevSpace env vars set:**
```yaml
AP_EXECUTION_ENGINE: dapr
AP_WORKFLOW_ORCHESTRATOR_URL: http://workflow-orchestrator.workflow-builder.svc.cluster.local:8080
AP_INTERNAL_URL: http://activepieces.activepieces.svc.cluster.local:3000
AP_EXECUTION_MODE: UNSANDBOXED
AP_EDITION: ce
AP_ENVIRONMENT: dev
```

## What's Working (E2E Verified)

| Feature | Status | Notes |
|---------|--------|-------|
| AP builds from source via DevSpace | Verified | Both server-api (esbuild) and engine (webpack) compile |
| Dev user auto-seeded | Verified | `dev@ap.com` / `12345678` |
| Flow CRUD (create, update, publish) | Verified | Standard AP flow editor works unchanged |
| Dapr dispatch (AP → orchestrator) | Verified | `addToQueue()` routes to `executeFlowViaDapr()` |
| CODE steps via Dapr | Verified | `_code/execute` → fn-activepieces, `export` keyword stripped |
| Multi-step variable resolution | Verified | `{{trigger.field}}`, `{{step_1.field}}` resolve correctly |
| ROUTER branching | Verified | EXECUTE_FIRST_MATCH evaluates conditions, runs correct branch |
| Callback (orchestrator → AP) | Code complete | `send_ap_callback` activity posts status + step outputs |
| Step progress updates | Code complete | `send_ap_step_update` activity posts per-step progress |
| Connection decrypt API | Code complete | `POST /v1/dapr/connections/decrypt` returns raw credentials |
| DELAY pause/resume | Code complete | `ctx.create_timer()` with server-side `delaySeconds` |
| WEBHOOK pause/resume | Code complete | `ctx.wait_for_external_event()` with 24h timeout |
| PIECE action execution | Code complete | AP piece → function-router → fn-activepieces → AP piece SDK |

## What's NOT Working / Not Yet Tested

| Feature | Status | Notes |
|---------|--------|-------|
| Full AP→orchestrator→AP E2E | Not tested | Need to trigger from AP UI with `AP_EXECUTION_ENGINE=dapr` and verify run viewer shows results |
| PIECE with credentials E2E | Not tested | Need AP running with DevSpace + a configured OAuth2 connection |
| LOOP_ON_ITEMS | Code complete, untested | Inline iteration in workflow, each body step via activity |
| Pause resume from AP UI | Not tested | AP needs `daprInstanceId` stored in `pauseMetadata` column |
| Run viewer live updates | Not tested | Step-update callback writes to logs file, but AP UI polling not verified |
| Flow run history | Not tested | Callback saves final status, but AP's flow run list query not verified |
| Durability (pod restart mid-execution) | Not tested | Dapr should replay workflow, but no kill-and-verify test done |
| Error propagation | Partial | Failed steps show in workflow output but AP error display not verified |
| Trigger types (webhook, schedule, polling) | Not tested | Only manual trigger tested; webhook/schedule triggers use same `addToQueue()` path |
| `flow_run.pauseMetadata` column | Not migrated | Column added in entity but no TypeORM migration generated yet |

## Known Issues

1. **No TypeORM migration for `pauseMetadata`**: The `flow_run` entity has a `pauseMetadata` jsonb column added, but no migration file exists. On a fresh DB it may fail. Workaround: `ALTER TABLE flow_run ADD COLUMN IF NOT EXISTS "pauseMetadata" jsonb;`

2. **AP changes are uncommitted**: The 4 modified files and 3 new files are not committed to the `100-daprize` branch. They exist only in the working tree.

3. **Piece sync selective**: DevSpace only syncs 7 pieces (framework, common, custom, facebook-leads, intercom, slack, square) because the full `packages/pieces/community` dir has 600+ pieces and is too large. Pieces not synced will fail to compile if server-api imports them.

4. **AP API routes prefix**: AP uses `/v1/` prefix (NOT `/api/v1/`). The Dapr callback URLs must use `/api/v1/dapr/...` because the controllers are registered under the `/v1/dapr` Fastify prefix and the app itself is registered under `/api`.

5. **Helm chart conflict**: On first DevSpace start with an existing Helm-deployed AP, may need to delete old platform data if `getOldestPlatform` conflicts. Run: `DELETE FROM platform WHERE id != (SELECT id FROM platform ORDER BY created LIMIT 1);`

## Related Repositories

| Repo | Branch | Contains |
|------|--------|----------|
| `PittampalliOrg/activepieces` | `100-daprize` | **This repo** — AP fork with Dapr dispatch |
| `PittampalliOrg/workflow-builder` | `100-activpieces-integration` | workflow-orchestrator, fn-activepieces, function-router, Next.js BFF |
| `PittampalliOrg/stacks` | `main` | K8s manifests, ArgoCD apps, ConfigMaps |

## Key Services in workflow-builder Repo

| Service | Language | Purpose |
|---------|----------|---------|
| `workflow-orchestrator` | Python/Dapr | Dapr workflow runtime: `ap_workflow.py` walks AP flow chain |
| `fn-activepieces` | TypeScript/Fastify | Executes 25 AP piece actions via piece SDK |
| `function-router` | TypeScript/Fastify | Routes execution to fn-activepieces, decrypts credentials |
| `workflow-builder` (Next.js) | TypeScript | UI + BFF: pieces API, connections API, OAuth2, dynamic dropdowns |

## Quick Reference

```bash
# Start AP dev mode
cd ~/repos/PittampalliOrg/activepieces/100-daprize
devspace dev

# Port forward (if not auto)
kubectl port-forward -n activepieces svc/activepieces 3333:3000

# Sign in
# URL: https://activepieces.cnoe.localtest.me:8443
# User: dev@ap.com / 12345678

# Check orchestrator logs
kubectl logs -n workflow-builder -l app=workflow-orchestrator -c workflow-orchestrator --tail=50

# Check fn-activepieces logs
kubectl logs -n workflow-builder -l app=fn-activepieces --tail=50

# Check function-router logs
kubectl logs -n workflow-builder -l app=function-router -c function-router --tail=50

# Trigger a test flow directly via orchestrator
kubectl exec -n workflow-builder deploy/workflow-orchestrator -c workflow-orchestrator -- \
  python -c "import requests; requests.post('http://localhost:8080/api/v2/ap-workflows', json={...})"
```

---

**Last Updated**: 2026-02-07
**AP Base Version**: 0.78.0
**Status**: Phases 0-5 code complete, Phase 2 E2E verified (CODE, variables, ROUTER)
