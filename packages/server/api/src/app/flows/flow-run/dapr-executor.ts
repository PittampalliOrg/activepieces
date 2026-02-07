import { AppSystemProp, WorkerSystemProp } from '@activepieces/server-shared'
import {
    ExecutionType,
    FlowRun,
    FlowVersion,
    PauseType,
    PlatformId,
    ProgressUpdateType,
} from '@activepieces/shared'
import axios from 'axios'
import { FastifyBaseLogger } from 'fastify'
import { system } from '../../helper/system/system'
import { flowVersionService } from '../flow-version/flow-version.service'

const ORCHESTRATOR_URL = system.get(AppSystemProp.WORKFLOW_ORCHESTRATOR_URL)

type DaprExecuteParams = {
    flowRun: FlowRun
    platformId: PlatformId
    payload: unknown
    executeTrigger: boolean
    executionType: ExecutionType
    progressUpdateType: ProgressUpdateType
    synchronousHandlerId: string | undefined
    httpRequestId: string | undefined
}

/**
 * Dispatches a flow execution to the Dapr workflow orchestrator instead of BullMQ.
 *
 * For BEGIN: starts a new Dapr workflow instance.
 * For RESUME: raises an external event on the existing paused workflow.
 *
 * Fire-and-forget: the orchestrator will call back to AP's
 * POST /api/v1/dapr/flow-run-callback when the flow completes.
 */
export async function executeFlowViaDapr(
    params: DaprExecuteParams,
    log: FastifyBaseLogger,
): Promise<void> {
    const orchestratorUrl = ORCHESTRATOR_URL
    if (!orchestratorUrl) {
        throw new Error(
            'AP_WORKFLOW_ORCHESTRATOR_URL is not set but AP_EXECUTION_ENGINE=dapr. '
            + 'Set AP_WORKFLOW_ORCHESTRATOR_URL to the workflow-orchestrator service URL.',
        )
    }

    // RESUME: raise an external event on the paused Dapr workflow
    if (params.executionType === ExecutionType.RESUME) {
        await resumeFlowViaDapr(params, orchestratorUrl, log)
        return
    }

    // BEGIN: start a new workflow
    const flowVersion = await flowVersionService(log).getOneOrThrow(
        params.flowRun.flowVersionId,
    )

    const callbackUrl = buildCallbackUrl()

    const requestBody = {
        flowRunId: params.flowRun.id,
        projectId: params.flowRun.projectId,
        platformId: params.platformId,
        flowVersionId: params.flowRun.flowVersionId,
        flowId: params.flowRun.flowId,
        executionType: params.executionType,
        triggerPayload: params.payload,
        executeTrigger: params.executeTrigger,
        progressUpdateType: params.progressUpdateType,
        callbackUrl,
        // Send the full flow version so the orchestrator can walk the action chain
        flowVersion: serializeFlowVersion(flowVersion),
    }

    log.info({
        flowRunId: params.flowRun.id,
        orchestratorUrl,
        flowVersionId: params.flowRun.flowVersionId,
    }, '[DaprExecutor] Dispatching flow to Dapr workflow orchestrator')

    try {
        // Fire-and-forget: don't await the workflow completion
        await axios.post(
            `${orchestratorUrl}/api/v2/ap-workflows`,
            requestBody,
            {
                timeout: 10_000, // 10s timeout for the dispatch call itself
                headers: {
                    'Content-Type': 'application/json',
                },
            },
        )

        log.info({
            flowRunId: params.flowRun.id,
        }, '[DaprExecutor] Flow dispatched successfully')
    }
    catch (error: unknown) {
        const errMsg = error instanceof Error ? error.message : String(error)
        log.error({
            flowRunId: params.flowRun.id,
            error: errMsg,
        }, '[DaprExecutor] Failed to dispatch flow to orchestrator')
        throw error
    }
}

/**
 * Resume a paused Dapr workflow by raising an external event.
 *
 * The paused workflow is waiting on `ctx.wait_for_external_event('resume-{requestId}')`.
 * We read the `daprInstanceId` and `requestId` from the flow_run's `pauseMetadata`
 * (stored by the callback controller when the orchestrator reported PAUSED status).
 */
async function resumeFlowViaDapr(
    params: DaprExecuteParams,
    orchestratorUrl: string,
    log: FastifyBaseLogger,
): Promise<void> {
    const pauseMetadata = params.flowRun.pauseMetadata as (Record<string, unknown> | undefined)

    if (!pauseMetadata) {
        log.warn({
            flowRunId: params.flowRun.id,
        }, '[DaprExecutor] RESUME requested but no pauseMetadata on flow_run, falling back to new workflow')
        // Fallback: start a new workflow (handles the case where pauseMetadata wasn't stored)
        params.executionType = ExecutionType.BEGIN
        return executeFlowViaDapr(params, log)
    }

    const daprInstanceId = pauseMetadata.daprInstanceId as string | undefined
    const pauseType = pauseMetadata.type as string | undefined

    if (!daprInstanceId) {
        log.warn({
            flowRunId: params.flowRun.id,
            pauseType,
        }, '[DaprExecutor] RESUME requested but no daprInstanceId in pauseMetadata, falling back to new workflow')
        params.executionType = ExecutionType.BEGIN
        return executeFlowViaDapr(params, log)
    }

    // For WEBHOOK pauses, raise the event to unblock the waiting workflow
    if (pauseType === PauseType.WEBHOOK) {
        const requestId = pauseMetadata.requestId as string

        log.info({
            flowRunId: params.flowRun.id,
            daprInstanceId,
            requestId,
        }, '[DaprExecutor] Resuming paused Dapr workflow via external event')

        try {
            await axios.post(
                `${orchestratorUrl}/api/v2/workflows/${daprInstanceId}/events`,
                {
                    eventName: `resume-${requestId}`,
                    eventData: params.payload,
                },
                {
                    timeout: 10_000,
                    headers: { 'Content-Type': 'application/json' },
                },
            )

            log.info({
                flowRunId: params.flowRun.id,
                daprInstanceId,
            }, '[DaprExecutor] Resume event raised successfully')
        }
        catch (error: unknown) {
            const errMsg = error instanceof Error ? error.message : String(error)
            log.error({
                flowRunId: params.flowRun.id,
                daprInstanceId,
                error: errMsg,
            }, '[DaprExecutor] Failed to raise resume event')
            throw error
        }
        return
    }

    // DELAY pauses are handled by Dapr timers automatically (no resume action needed from AP).
    // If we get here with DELAY type, it means the timer should have already fired.
    log.info({
        flowRunId: params.flowRun.id,
        pauseType,
    }, '[DaprExecutor] RESUME for non-WEBHOOK pause type, Dapr timer handles this automatically')
}

function buildCallbackUrl(): string {
    const internalUrl = system.get(AppSystemProp.INTERNAL_URL)
    const frontendUrl = system.get(WorkerSystemProp.FRONTEND_URL)
    const baseUrl = internalUrl ?? frontendUrl ?? 'http://localhost:3000'
    // AP_INTERNAL_URL uses K8s service port 80, which routes to the Vite proxy
    // on targetPort 4200. The Vite proxy expects /api/v1/... and forwards to Fastify.
    return `${baseUrl}/api/v1/dapr/flow-run-callback`
}

/**
 * Serialize the FlowVersion into the format the orchestrator expects.
 * Includes trigger and the full action chain (nextAction linked list).
 */
function serializeFlowVersion(flowVersion: FlowVersion): Record<string, unknown> {
    return {
        id: flowVersion.id,
        flowId: flowVersion.flowId,
        displayName: flowVersion.displayName,
        trigger: flowVersion.trigger,
        valid: flowVersion.valid,
        state: flowVersion.state,
    }
}
