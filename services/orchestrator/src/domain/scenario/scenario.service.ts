import { LabSummary, listLabs, loadLab, loadWalkthrough, toSummary, Walkthrough, WalkthroughError } from '@vulnlab/shared'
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

/** Throws LabError if the lab itself does not exist; WalkthroughError if it has none yet. */
export function getWalkthrough(id: string): Walkthrough {
    // loadLab() first, so an unknown lab id reports "no such lab" rather than
    // "no walkthrough.yaml yet" (that would leak which ids are real labs).
    loadLab(config.LABS_DIR, id)
    return loadWalkthrough(config.LABS_DIR, id)
}
