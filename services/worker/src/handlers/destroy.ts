import Dockerode from "dockerode"
import { Lab } from "../lab.model"
import { logger } from "../logger"
import { JobMessage } from "@vulnlab/shared"

export async function handleDestroy(message: JobMessage): Promise<void> {
    const lab = await Lab.findById(message.labId)

    if (!lab) {
        logger.error({ labId: message.labId, msg: 'Lab not found for destroy' })
        return
    }

    const docker = new Dockerode({ host: 'host.docker.internal', port: 2375 })

    try {
        if (lab.containerId) {
            try {
                const container = docker.getContainer(lab.containerId)
                await container.stop()
                await container.remove()
                logger.info({ labId: message.labId, msg: 'Container removed' })
            } catch (err) {
                logger.warn({ labId: message.labId, err, msg: 'Container already gone, continuing' })
            }
        }

        if (lab.networkId) {
            try {
                const network = docker.getNetwork(lab.networkId)
                await network.remove()
                logger.info({ labId: message.labId, msg: 'Network removed' })
            } catch (err) {
                logger.warn({ labId: message.labId, err, msg: 'Network already gone, continuing' })
            }
        }

        await Lab.findByIdAndUpdate(message.labId, {
            status: 'DESTROYED',
            accessUrl: null
        })

        logger.info({ labId: message.labId, msg: 'Lab destroyed' })

    } catch (err) {
        logger.error({ labId: message.labId, err, msg: 'Destroy failed' })
        await Lab.findByIdAndUpdate(message.labId, { status: 'FAILED' })
    }
}