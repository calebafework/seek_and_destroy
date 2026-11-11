import { Lab } from "../lab.model"
import { logger } from "../logger"
import { JobMessage } from "@vulnlab/shared"
import { errorMessage, markFailed, resourcesOf, teardownLab } from "../docker/labRuntime"

export async function handleDestroy(message: JobMessage): Promise<void> {
    const lab = await Lab.findByIdAndUpdate(message.labId, { status: 'DESTROYING' }, { new: true })

    if (!lab) {
        logger.error({ labId: message.labId, msg: 'Lab not found for destroy' })
        return
    }

    try {
        await teardownLab(message.labId, resourcesOf(lab))

        // Only now, with everything confirmed gone, is the lab DESTROYED.
        await Lab.findByIdAndUpdate(message.labId, {
            status: 'DESTROYED',
            accessUrl: null,
            endpoints: [],
            containerIds: [],
            failureReason: null
        })
        logger.info({ labId: message.labId, msg: 'Lab destroyed' })
    } catch (err) {
        logger.error({ labId: message.labId, err, msg: 'Destroy failed' })
        // FAILED -> DESTROYING is a valid transition, so the user can retry.
        await markFailed(message.labId, errorMessage(err))
    }
}
