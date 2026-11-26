import { Router, Request, Response } from 'express'
import { LabError, WalkthroughError } from '@vulnlab/shared'
import { getScenario, getWalkthrough, listScenarios } from './scenario.service'
import { logger } from '../../logger'

export const scenarioRouter = Router()

// The dashboard's lab list. Built from the lab registry on every request, so
// adding a folder under labs/ makes it appear without restarting anything.
scenarioRouter.get('/', (_req: Request, res: Response) => {
    try {
        return res.status(200).json(listScenarios())
    } catch (err) {
        logger.error({ err, msg: 'Failed to list scenarios' })
        return res.status(500).json({ error: 'Internal server error' })
    }
})

scenarioRouter.get('/:id', (req: Request, res: Response) => {
    try {
        return res.status(200).json(getScenario(req.params.id))
    } catch (err) {
        if (err instanceof LabError) {
            return res.status(err.code === 'NOT_FOUND' ? 404 : 422).json({ error: err.message })
        }
        logger.error({ err, msg: 'Failed to load scenario' })
        return res.status(500).json({ error: 'Internal server error' })
    }
})

// The walkthrough for one lab: hints and steps per objective. Separate from
// GET /scenarios/:id so listing labs never has to carry (or filter out) spoilers.
scenarioRouter.get('/:id/walkthrough', (req: Request, res: Response) => {
    try {
        return res.status(200).json(getWalkthrough(req.params.id))
    } catch (err) {
        if (err instanceof LabError) {
            return res.status(err.code === 'NOT_FOUND' ? 404 : 422).json({ error: err.message })
        }
        if (err instanceof WalkthroughError) {
            // A real lab with no walkthrough.yaml yet: a normal, expected state,
            // not a server problem, so 404 rather than 500 either way.
            return res.status(404).json({ error: err.message })
        }
        logger.error({ err, msg: 'Failed to load walkthrough' })
        return res.status(500).json({ error: 'Internal server error' })
    }
})
