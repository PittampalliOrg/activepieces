import { securityAccess } from '@activepieces/server-shared'
import {
    isNil,
} from '@activepieces/shared'
import {
    FastifyPluginAsyncTypebox,
    Type,
} from '@fastify/type-provider-typebox'
import { StatusCodes } from 'http-status-codes'
import { appConnectionService } from './app-connection-service/app-connection-service'

/**
 * Internal connection decrypt endpoint for the Dapr workflow orchestrator / function-router.
 * Returns decrypted connection values for piece execution.
 *
 * Route: POST /api/v1/dapr/connections/decrypt
 *
 * This endpoint uses public security (no auth required) since it is an
 * internal service-to-service call. In production, restrict via network policy.
 */
export const daprConnectionController: FastifyPluginAsyncTypebox = async (app) => {
    app.post(
        '/connections/decrypt',
        DecryptConnectionRequest,
        async (request, reply) => {
            const { externalId, projectId, platformId } = request.body

            request.log.info({
                externalId,
                projectId,
            }, '[DaprConnection] Decrypt connection request')

            const connection = await appConnectionService(request.log).getOne({
                externalId,
                projectId,
                platformId,
            })

            if (isNil(connection)) {
                request.log.warn({ externalId, projectId }, '[DaprConnection] Connection not found')
                return reply.status(StatusCodes.NOT_FOUND).send({
                    error: 'Connection not found',
                    externalId,
                })
            }

            // Return the decrypted connection value
            // The connection is already decrypted by appConnectionService.getOne()
            return reply.status(StatusCodes.OK).send({
                id: connection.id,
                externalId: connection.externalId,
                type: connection.type,
                pieceName: connection.pieceName,
                value: connection.value,
            })
        },
    )
}

const DecryptConnectionRequest = {
    config: {
        security: securityAccess.public(),
        skipAuth: true,
    },
    schema: {
        body: Type.Object({
            externalId: Type.String(),
            projectId: Type.String(),
            platformId: Type.String(),
        }),
    },
}
