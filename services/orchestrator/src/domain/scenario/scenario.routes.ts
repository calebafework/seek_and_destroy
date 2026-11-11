import { Router, Request, Response } from 'express'
import { LabError } from '@vulnlab/shared'
import { getScenario, listScenarios } from './scenario.service'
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
