import { securityAccess } from '@activepieces/server-shared'
import {
    apId,
    FileCompression,
    FileType,
    FlowRunStatus,
    isNil,
} from '@activepieces/shared'
import {
    FastifyPluginAsyncTypebox,
    Type,
} from '@fastify/type-provider-typebox'
import { StatusCodes } from 'http-status-codes'
import { fileService } from '../../file/file.service'
import { flowRunRepo } from './flow-run-service'
import { flowRunSideEffects } from './flow-run-side-effects'

/**
 * Internal callback endpoint for the Dapr workflow orchestrator.
 * Called when a flow execution completes (or updates progress).
 *
 * Route: POST /api/v1/dapr/flow-run-callback
 *
 * This endpoint uses public security (no auth required) since it is an
 * internal service-to-service call. In production, restrict via network policy.
 */
export const daprCallbackController: FastifyPluginAsyncTypebox = async (app) => {
    app.post(
        '/flow-run-callback',
        FlowRunCallbackRequest,
        async (request, reply) => {
            const { flowRunId, status, steps, failedStep, duration, pauseMetadata } = request.body

            request.log.info({
                flowRunId,
                status,
                stepsCount: steps ? Object.keys(steps).length : 0,
            }, '[DaprCallback] Received flow run callback from orchestrator')

            const existingRun = await flowRunRepo().findOneBy({ id: flowRunId })
            if (isNil(existingRun)) {
                request.log.warn({ flowRunId }, '[DaprCallback] Flow run not found')
                return reply.status(StatusCodes.NOT_FOUND).send({
                    error: 'Flow run not found',
                    flowRunId,
                })
            }

            const now = new Date().toISOString()
            const isTerminal = [
                FlowRunStatus.SUCCEEDED,
                FlowRunStatus.FAILED,
                FlowRunStatus.CANCELED,
                FlowRunStatus.INTERNAL_ERROR,
                FlowRunStatus.TIMEOUT,
            ].includes(status)

            // Update the flow_run row
            const updateData: Record<string, unknown> = {
                status,
                updated: now,
            }

            if (isTerminal) {
                updateData.finishTime = now
            }

            if (failedStep) {
                updateData.failedStep = failedStep
            }

            if (duration) {
                updateData.duration = duration
            }

            // Store pause metadata for PAUSED status (needed for resume)
            if (status === FlowRunStatus.PAUSED && pauseMetadata) {
                updateData.pauseMetadata = pauseMetadata
                request.log.info({
                    flowRunId,
                    pauseType: pauseMetadata.type,
                    requestId: pauseMetadata.requestId,
                    daprInstanceId: pauseMetadata.daprInstanceId,
                }, '[DaprCallback] Flow paused, storing pause metadata')
            }

            // Save step outputs as a logs file (AP run viewer reads from logsFileId)
            if (steps && Object.keys(steps).length > 0) {
                try {
                    const logsFileId = existingRun.logsFileId ?? apId()

                    const executionOutput = {
                        executionState: {
                            steps,
                            tags: [],
                        },
                    }
                    const content = Buffer.from(JSON.stringify(executionOutput))

                    await fileService(request.log).save({
                        fileId: logsFileId,
                        projectId: existingRun.projectId,
                        data: content,
                        size: content.length,
                        type: FileType.FLOW_RUN_LOG,
                        compression: FileCompression.NONE,
                        metadata: {
                            flowRunId,
                            projectId: existingRun.projectId,
                        },
                    })

                    updateData.logsFileId = logsFileId
                    updateData.stepsCount = Object.keys(steps).length

                    request.log.info({
                        flowRunId,
                        logsFileId,
                        stepsCount: Object.keys(steps).length,
                    }, '[DaprCallback] Saved execution logs file')
                }
                catch (fileError) {
                    request.log.error({
                        flowRunId,
                        error: fileError instanceof Error ? fileError.message : String(fileError),
                    }, '[DaprCallback] Failed to save logs file, steps will not be visible in run viewer')
                }
            }

            await flowRunRepo().update(flowRunId, updateData)

            // Trigger side effects on completion (notifications, etc.)
            if (isTerminal) {
                const updatedRun = await flowRunRepo().findOneByOrFail({ id: flowRunId })
                await flowRunSideEffects(request.log).onFinish(updatedRun)
            }

            request.log.info({
                flowRunId,
                status,
                isTerminal,
            }, '[DaprCallback] Flow run updated successfully')

            return reply.status(StatusCodes.OK).send({ success: true })
        },
    )

    // Per-step progress updates (called during execution, not just at the end)
    app.post(
        '/flow-run-step-update',
        FlowRunStepUpdateRequest,
        async (request, reply) => {
            const { flowRunId, stepName, stepOutput } = request.body

            request.log.info({
                flowRunId,
                stepName,
            }, '[DaprCallback] Received step progress update')

            const existingRun = await flowRunRepo().findOneBy({ id: flowRunId })
            if (isNil(existingRun)) {
                return reply.status(StatusCodes.NOT_FOUND).send({
                    error: 'Flow run not found',
                })
            }

            // Update status to RUNNING if it's still QUEUED
            if (existingRun.status === FlowRunStatus.QUEUED) {
                await flowRunRepo().update(flowRunId, {
                    status: FlowRunStatus.RUNNING,
                    startTime: new Date().toISOString(),
                    updated: new Date().toISOString(),
                })
            }

            // If step output provided, update the logs file incrementally
            if (stepOutput && existingRun.logsFileId) {
                try {
                    const logsData = await fileService(request.log).getDataOrUndefined({
                        fileId: existingRun.logsFileId,
                        projectId: existingRun.projectId,
                    })

                    let executionState = { steps: {} as Record<string, unknown>, tags: [] as string[] }
                    if (logsData) {
                        const parsed = JSON.parse(logsData.data.toString('utf-8'))
                        executionState = parsed.executionState ?? executionState
                    }

                    executionState.steps[stepName] = stepOutput

                    const content = Buffer.from(JSON.stringify({ executionState }))
                    await fileService(request.log).save({
                        fileId: existingRun.logsFileId,
                        projectId: existingRun.projectId,
                        data: content,
                        size: content.length,
                        type: FileType.FLOW_RUN_LOG,
                        compression: FileCompression.NONE,
                        metadata: {
                            flowRunId,
                            projectId: existingRun.projectId,
                        },
                    })
                }
                catch (fileError) {
                    request.log.warn({
                        flowRunId,
                        stepName,
                        error: fileError instanceof Error ? fileError.message : String(fileError),
                    }, '[DaprCallback] Failed to update logs file for step')
                }
            }

            return reply.status(StatusCodes.OK).send({ success: true })
        },
    )
}

const FlowRunCallbackRequest = {
    config: {
        security: securityAccess.public(),
        skipAuth: true,
    },
    schema: {
        body: Type.Object({
            flowRunId: Type.String(),
            status: Type.Enum(FlowRunStatus),
            steps: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
            failedStep: Type.Optional(Type.Object({
                name: Type.String(),
                displayName: Type.Optional(Type.String()),
                message: Type.Optional(Type.String()),
            })),
            duration: Type.Optional(Type.Number()),
            pauseMetadata: Type.Optional(Type.Object({
                type: Type.String(),
                resumeDateTime: Type.Optional(Type.String()),
                requestId: Type.Optional(Type.String()),
                response: Type.Optional(Type.Unknown()),
                daprInstanceId: Type.Optional(Type.String()),
            })),
        }),
    },
}

const FlowRunStepUpdateRequest = {
    config: {
        security: securityAccess.public(),
        skipAuth: true,
    },
    schema: {
        body: Type.Object({
            flowRunId: Type.String(),
            stepName: Type.String(),
            stepOutput: Type.Optional(Type.Unknown()),
        }),
    },
}
