import { Lab } from "../lab.model"
import { logger } from "../logger"
import { JobMessage } from "@vulnlab/shared"
import { errorMessage, markFailed, provisionLab, resourcesOf, teardownLab } from "../docker/labRuntime"

export async function handleReset(message: JobMessage): Promise<void> {
    const lab = await Lab.findByIdAndUpdate(
        message.labId,
        { status: 'RESETTING', failureReason: null },
        { new: true }
    )

    if (!lab) {
        logger.error({ labId: message.labId, msg: 'Lab not found for reset' })
        return
    }

    // A reset is "destroy everything, then deploy again". Removing the old
    // containers (and their volumes) is what restores a clean, re-seeded lab.
    try {
        await teardownLab(message.labId, resourcesOf(lab))
        logger.info({ labId: message.labId, msg: 'Old lab removed' })
    } catch (err) {
        logger.error({ labId: message.labId, err, msg: 'Reset failed during teardown' })
        await markFailed(message.labId, errorMessage(err))
        return
    }

    await provisionLab(message.labId, lab.scenarioId)
}
