import { Lab } from "../lab.model"
import { logger } from "../logger"
import { JobMessage } from "@vulnlab/shared"
import { provisionLab } from "../docker/labRuntime"

export async function handleDeploy(message: JobMessage): Promise<void> {
    // Tell the dashboard work has started, and clear any reason left from a
    // previous failure.
    const lab = await Lab.findByIdAndUpdate(
        message.labId,
        { status: 'DEPLOYING', failureReason: null },
        { new: true }
    )

    if (!lab) {
        logger.error({ labId: message.labId, msg: 'Lab not found' })
        return
    }

    // provisionLab never throws: it records RUNNING or FAILED itself.
    await provisionLab(message.labId, lab.scenarioId)
}
