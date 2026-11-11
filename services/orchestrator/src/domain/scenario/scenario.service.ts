import { LabSummary, listLabs, loadLab, toSummary } from '@vulnlab/shared'
import { config } from '../../config'
import { logger } from '../../logger'

/** Thrown when a lab exists but cannot run on the Docker substrate. */
export class ScenarioNotDeployableError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'ScenarioNotDeployableError'
    }
}

/** Every valid lab in the registry. Broken labs are skipped and logged. */
export function listScenarios(): LabSummary[] {
    const { labs, invalid } = listLabs(config.LABS_DIR)
    for (const bad of invalid) {
        logger.warn({ lab: bad.id, msg: `Skipping invalid lab: ${bad.error}` })
    }
    return labs
}

/** Throws LabError (NOT_FOUND / INVALID) if the lab is missing or malformed. */
export function getScenario(id: string): LabSummary {
    return toSummary(loadLab(config.LABS_DIR, id).manifest)
}

export function requireDeployableScenario(id: string): LabSummary {
    const scenario = getScenario(id)
    if (!scenario.deployable) {
        throw new ScenarioNotDeployableError(scenario.unavailableReason ?? `lab '${id}' cannot be deployed`)
    }
    return scenario
}
