import mongoose from "mongoose"
import { Router, Request, Response } from "express"
import { z } from "zod"
import { LabError } from "@vulnlab/shared"
import { createLab, getLabById, LabConflictError, listActiveLabs, requestLabAction } from "./lab.service"
import { requireDeployableScenario, ScenarioNotDeployableError } from "../scenario/scenario.service"
import { logger } from "../../logger"

export const labRouter = Router()

const CreateLabSchema = z.object({
    scenarioId:  z.string().min(1)
})

// A malformed id (anything that is not a 24-character hex ObjectId) can never
// match a lab. Answer 404 up front instead of letting MongoDB throw a cast
// error that would surface as a 500.
const isLabId = (id: string) => mongoose.isValidObjectId(id)

labRouter.post('/', async (req: Request, res: Response) =>{
    const parsed = CreateLabSchema.safeParse(req.body)

    if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.format() })
    }

    try {
        // Only labs that really exist in the registry (and can run on Docker)
        // may be launched. Without this check any string became a PENDING lab
        // that the worker would later fail on.
        requireDeployableScenario(parsed.data.scenarioId)

        const lab = await createLab(parsed.data.scenarioId)
        return res.status(202).json({ labId: lab._id, status: lab.status })
    } catch (err) {
        if (err instanceof LabError) {
            return res.status(err.code === 'NOT_FOUND' ? 404 : 422).json({ error: err.message })
        }
        if (err instanceof ScenarioNotDeployableError) {
            return res.status(422).json({ error: err.message })
        }
        logger.error({ err, msg: 'Failed to create lab' })
        return res.status(500).json({ error: 'Internal server error'})
    }
})

// Labs that still exist (anything not DESTROYED), newest first. The dashboard
// uses this to re-attach to running labs after a page refresh.
labRouter.get('/', async (_req: Request, res: Response) => {
    try {
        return res.status(200).json(await listActiveLabs())
    } catch (err) {
        logger.error({ err, msg: 'Failed to list labs' })
        return res.status(500).json({ error: 'Internal server error'})
    }
})

labRouter.get('/:id', async (req: Request, res: Response) => {
    if (!isLabId(req.params.id)) return res.status(404).json({ error: 'Lab not found' })

    try {
        const lab = await getLabById(req.params.id)

        if (!lab) {
            return res.status(404).json({ error: 'Lab not found' })
        }
        return res.status(200).json(lab)
    } catch (err) {
        logger.error({ err, msg: 'Failed to fetch lab' })
        return res.status(500).json({ error: 'Internal server error'})
    }
})

labRouter.post('/:id/reset', async (req: Request, res: Response) => {
    if (!isLabId(req.params.id)) return res.status(404).json({ error: 'Lab not found' })

    try {
        const lab = await requestLabAction(req.params.id, 'lab.reset')
        if (!lab) return res.status(404).json({ error: 'Lab not found' })
        return res.status(202).json({ labId: lab._id, status: lab.status })
    } catch (err) {
        if (err instanceof LabConflictError) {
            logger.warn({ err, msg: 'Reset request rejected' })
            return res.status(409).json({ error: err.message })
        }
        logger.error({ err, msg: 'Failed to request reset' })
        return res.status(500).json({ error: 'Internal server error' })
    }
})

labRouter.delete('/:id', async (req: Request, res: Response) => {
    if (!isLabId(req.params.id)) return res.status(404).json({ error: 'Lab not found' })

    try {
        const lab = await requestLabAction(req.params.id, 'lab.destroy')
        if (!lab) return res.status(404).json({ error: 'Lab not found' })
        return res.status(202).json({ labId: lab._id, status: lab.status })
    } catch (err) {
        if (err instanceof LabConflictError) {
            logger.warn({ err, msg: 'Destroy request rejected' })
            return res.status(409).json({ error: err.message })
        }
        logger.error({ err, msg: 'Failed to request destroy' })
        return res.status(500).json({ error: 'Internal server error' })
    }
})
