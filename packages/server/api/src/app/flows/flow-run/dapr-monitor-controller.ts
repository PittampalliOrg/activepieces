import { ProjectResourceType, securityAccess } from '@activepieces/server-shared'
import {
    FlowRunStatus,
    isNil,
    Permission,
    PrincipalType,
} from '@activepieces/shared'
import {
    FastifyPluginAsyncTypebox,
    Type,
} from '@fastify/type-provider-typebox'
import { StatusCodes } from 'http-status-codes'
import { fileService } from '../../file/file.service'
import { flowRunRepo } from './flow-run-service'

/**
 * Dapr Monitor API endpoints — user-facing, auth-required.
 *
 * Prefix: /v1/dapr
 *
 * GET /monitor/executions          — list flow runs with search/filter/pagination
 * GET /monitor/executions/:instanceId — single execution detail with step outputs
 * GET /monitor/stats               — aggregated stats grouped by flow
 */
export const daprMonitorController: FastifyPluginAsyncTypebox = async (app) => {

    // ── List executions ─────────────────────────────────────────────────
    app.get(
        '/monitor/executions',
        ListExecutionsRequest,
        async (request, reply) => {
            const { search, status, limit, offset } = request.query
            const projectId = request.query.projectId

            let query = flowRunRepo()
                .createQueryBuilder('flow_run')
                .leftJoin('flow_run.flow', 'flow')
                .addSelect(['flow.displayName'])
                .where('flow_run.projectId = :projectId', { projectId })
                .orderBy('flow_run.created', 'DESC')

            if (search) {
                query = query.andWhere(
                    '(flow.displayName ILIKE :search OR flow_run.id ILIKE :search)',
                    { search: `%${search}%` },
                )
            }

            if (status) {
                const statuses = status.split(',').map((s) => s.trim())
                query = query.andWhere('flow_run.status IN (:...statuses)', { statuses })
            }

            const total = await query.getCount()

            const runs = await query
                .skip(offset ?? 0)
                .take(limit ?? 50)
                .getMany()

            const executions = runs.map((run) => ({
                instanceId: run.id,
                workflowType: 'ap-workflow',
                appId: 'activepieces',
                status: mapStatus(run.status),
                startTime: run.startTime ?? run.created,
                endTime: run.finishTime ?? null,
                workflowName: (run as any).flow?.displayName ?? run.flowId,
                flowRunStatus: run.status,
            }))

            return reply.status(StatusCodes.OK).send({
                executions,
                total,
                limit: limit ?? 50,
                offset: offset ?? 0,
            })
        },
    )

    // ── Single execution detail ─────────────────────────────────────────
    app.get(
        '/monitor/executions/:instanceId',
        GetExecutionDetailRequest,
        async (request, reply) => {
            const { instanceId } = request.params

            const existingRun = await flowRunRepo()
                .createQueryBuilder('flow_run')
                .leftJoin('flow_run.flow', 'flow')
                .addSelect(['flow.displayName'])
                .where('flow_run.id = :id', { id: instanceId })
                .getOne()

            if (isNil(existingRun)) {
                return reply.status(StatusCodes.NOT_FOUND).send({
                    error: 'Flow run not found',
                    instanceId,
                })
            }

            if (existingRun.projectId !== request.query.projectId) {
                return reply.status(StatusCodes.NOT_FOUND).send({
                    error: 'Flow run not found',
                    instanceId,
                })
            }

            // Read step outputs from logs file
            let steps: Record<string, unknown> = {}
            if (existingRun.logsFileId) {
                const logsData = await fileService(request.log).getDataOrUndefined({
                    fileId: existingRun.logsFileId,
                    projectId: existingRun.projectId,
                })
                if (logsData) {
                    try {
                        const parsed = JSON.parse(logsData.data.toString('utf-8'))
                        steps = parsed.executionState?.steps ?? {}
                    }
                    catch {
                        request.log.warn({ instanceId }, '[DaprMonitor] Failed to parse logs file')
                    }
                }
            }

            // Build execution history events from step data
            const events = Object.entries(steps).map(([stepName, stepOutput]) => ({
                stepName,
                output: stepOutput,
            }))

            // For non-terminal runs, optionally proxy to orchestrator for Dapr status
            let daprStatus: unknown = null
            const isNonTerminal = [FlowRunStatus.RUNNING, FlowRunStatus.QUEUED].includes(existingRun.status)
            const orchestratorUrl = process.env.AP_WORKFLOW_ORCHESTRATOR_URL

            if (isNonTerminal && orchestratorUrl) {
                try {
                    const controller = new AbortController()
                    const timeout = setTimeout(() => controller.abort(), 3000)
                    const resp = await fetch(
                        `${orchestratorUrl}/api/v2/workflows/${instanceId}/status`,
                        { signal: controller.signal },
                    )
                    clearTimeout(timeout)
                    if (resp.ok) {
                        daprStatus = await resp.json()
                    }
                }
                catch {
                    // Orchestrator unreachable or timed out — ignore
                }
            }

            return reply.status(StatusCodes.OK).send({
                instanceId: existingRun.id,
                workflowType: 'ap-workflow',
                appId: 'activepieces',
                status: mapStatus(existingRun.status),
                flowRunStatus: existingRun.status,
                startTime: existingRun.startTime ?? existingRun.created,
                endTime: existingRun.finishTime ?? null,
                workflowName: (existingRun as any).flow?.displayName ?? existingRun.flowId,
                flowId: existingRun.flowId,
                flowVersionId: existingRun.flowVersionId,
                steps,
                events,
                daprStatus,
                failedStep: existingRun.failedStep ?? null,
                pauseMetadata: existingRun.pauseMetadata ?? null,
            })
        },
    )

    // ── Aggregated stats ────────────────────────────────────────────────
    app.get(
        '/monitor/stats',
        GetStatsRequest,
        async (request, reply) => {
            const projectId = request.query.projectId

            const rawStats = await flowRunRepo()
                .createQueryBuilder('flow_run')
                .leftJoin('flow_run.flow', 'flow')
                .select('flow_run.flowId', 'flowId')
                .addSelect('flow.displayName', 'flowDisplayName')
                .addSelect('COUNT(*)::int', 'total')
                .addSelect(
                    `COUNT(*) FILTER (WHERE flow_run.status = '${FlowRunStatus.RUNNING}')::int`,
                    'running',
                )
                .addSelect(
                    `COUNT(*) FILTER (WHERE flow_run.status = '${FlowRunStatus.SUCCEEDED}')::int`,
                    'succeeded',
                )
                .addSelect(
                    `COUNT(*) FILTER (WHERE flow_run.status = '${FlowRunStatus.FAILED}')::int`,
                    'failed',
                )
                .where('flow_run.projectId = :projectId', { projectId })
                .groupBy('flow_run.flowId')
                .addGroupBy('flow.displayName')
                .getRawMany()

            const stats = rawStats.map((row) => ({
                flowId: row.flowId,
                flowDisplayName: row.flowDisplayName,
                total: row.total,
                running: row.running,
                succeeded: row.succeeded,
                failed: row.failed,
            }))

            const total = stats.reduce((sum, s) => sum + s.total, 0)

            return reply.status(StatusCodes.OK).send({
                stats,
                total,
            })
        },
    )
}

// ── Status mapping ──────────────────────────────────────────────────────

function mapStatus(status: FlowRunStatus): string {
    switch (status) {
        case FlowRunStatus.SUCCEEDED:
            return 'Completed'
        case FlowRunStatus.FAILED:
        case FlowRunStatus.INTERNAL_ERROR:
            return 'Failed'
        case FlowRunStatus.RUNNING:
            return 'Running'
        case FlowRunStatus.QUEUED:
            return 'Pending'
        case FlowRunStatus.PAUSED:
            return 'Suspended'
        case FlowRunStatus.CANCELED:
            return 'Terminated'
        case FlowRunStatus.TIMEOUT:
            return 'Failed'
        default:
            return 'Unknown'
    }
}

// ── Request schemas ─────────────────────────────────────────────────────

const ListExecutionsRequest = {
    config: {
        security: securityAccess.project(
            [PrincipalType.USER, PrincipalType.SERVICE],
            Permission.READ_RUN,
            { type: ProjectResourceType.QUERY },
        ),
    },
    schema: {
        querystring: Type.Object({
            projectId: Type.String(),
            search: Type.Optional(Type.String()),
            status: Type.Optional(Type.String()),
            limit: Type.Optional(Type.Number({ default: 50 })),
            offset: Type.Optional(Type.Number({ default: 0 })),
        }),
    },
}

const GetExecutionDetailRequest = {
    config: {
        security: securityAccess.project(
            [PrincipalType.USER, PrincipalType.SERVICE],
            Permission.READ_RUN,
            { type: ProjectResourceType.QUERY },
        ),
    },
    schema: {
        params: Type.Object({
            instanceId: Type.String(),
        }),
        querystring: Type.Object({
            projectId: Type.String(),
        }),
    },
}

const GetStatsRequest = {
    config: {
        security: securityAccess.project(
            [PrincipalType.USER, PrincipalType.SERVICE],
            Permission.READ_RUN,
            { type: ProjectResourceType.QUERY },
        ),
    },
    schema: {
        querystring: Type.Object({
            projectId: Type.String(),
        }),
    },
}
