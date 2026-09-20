import Dockerode from "dockerode"
import { Lab } from "../lab.model"
import { logger } from "../logger"
import { JobMessage } from "@vulnlab/shared"
import { deployContainer } from "../docker/deployContainer"

export async function handleReset(message: JobMessage): Promise<void> {
    const lab = await Lab.findByIdAndUpdate(
        message.labId,
        { status: 'RESETTING' },
        { new: true }
    )

    if (!lab) {
        logger.error({ labId: message.labId, msg: 'Lab not found for reset' })
        return
    }

    const docker = new Dockerode({ host: 'host.docker.internal', port: 2375 })

    try {
        if (lab.containerId) {
            try {
                const container = docker.getContainer(lab.containerId)
                await container.stop()
                await container.remove()
                logger.info({ labId: message.labId, msg: 'Old container removed' })
            } catch (err) {
                logger.warn({ labId: message.labId, err, msg: 'Old container already gone, continuing' })
            }
        }

        if (lab.networkId) {
            try {
                const network = docker.getNetwork(lab.networkId)
                await network.remove()
                logger.info({ labId: message.labId, msg: 'Old network removed' })
            } catch (err) {
                logger.warn({ labId: message.labId, err, msg: 'Old network already gone, continuing' })
            }
        }

        await deployContainer(message, docker)

    } catch (err) {
        logger.error({ labId: message.labId, err, msg: 'Reset failed' })
        await Lab.findByIdAndUpdate(message.labId, { status: 'FAILED' })
    }
}