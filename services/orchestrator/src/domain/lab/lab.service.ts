import { v4 as uuidv4} from 'uuid'
import { Lab, ILab } from './lab.model'
import { publishJob } from '../../infrastructure/queue'
import { JobMessage, LabStatus } from '@vulnlab/shared' 
import { logger } from '../../logger'

const VALID_TRANSITIONS: Record<LabStatus, LabStatus[]> = {
    PENDING: ['DEPLOYING', 'FAILED'],
    DEPLOYING: ['RUNNING', 'FAILED'],
    RUNNING: ['RESETTING', 'DESTROYING'],
    RESETTING: ['RUNNING', 'FAILED'],
    DESTROYING: ['DESTROYED', 'FAILED'],
    DESTROYED: [],
    FAILED: ['DESTROYING']
}

/** A request that conflicts with the lab's current state (maps to HTTP 409). */
export class LabConflictError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'LabConflictError'
    }
}

export function canTransition(from: LabStatus, to: LabStatus): boolean {
    return VALID_TRANSITIONS[from].includes(to)
}

export async function createLab(scenarioId: string): Promise<ILab> {
    const lab = await Lab.create({ scenarioId, status: 'PENDING' })

    const message: JobMessage = { 
        jobType: 'lab.deploy',
        labId: lab._id.toString(),
        scenarioId,
        timestamp: new Date().toISOString()
    }

    publishJob(message)
    logger.info({ labId: lab._id, scenarioId, msg: 'Lab created and job published'})

    return lab
}

export async function getLabById(LabId: string): Promise<ILab | null> {
    return Lab.findById(LabId)
}

export async function listActiveLabs(): Promise<ILab[]> {
    return Lab.find({ status: { $ne: 'DESTROYED' } }).sort({ createdAt: -1 }).limit(50)
}

export async function transitionLab(
    labId: string,
    to: LabStatus
): Promise<ILab | null> {
    const lab = await Lab.findById(labId)
    if (!lab) return null

    if (!canTransition(lab.status, to)) {
        logger.warn({ labId, from: lab.status, to, msg: 'Invalid state transition rejected' })
        throw new Error(`Cannot transition from ${lab.status} to ${to}`)
    }
    lab.status = to
    if (to === 'RUNNING') lab.startedAt = new Date()
        await lab.save()

    return lab
}

export async function requestLabAction(
    labId: string,
    action: 'lab.reset' | 'lab.destroy'
): Promise<ILab | null> {
    const lab = await Lab.findById(labId)
    if (!lab) return null

    const targetStatus: LabStatus = action === 'lab.reset' ? 'RESETTING' : 'DESTROYING'

    if (!canTransition(lab.status, targetStatus)) {
        logger.warn({ labId, from: lab.status, action, msg: 'Invalid action rejected' })
        throw new LabConflictError(`Cannot ${action} while lab is ${lab.status}`)
    }

    // Flip the status NOW, and only if it is still what we just read. That makes
    // the API's answer truthful (the lab really is RESETTING), stops a double
    // click from queueing two jobs (the second request sees RESETTING and is
    // rejected), and lets the dashboard watch the transition happen.
    const previous = lab.status
    const updated = await Lab.findOneAndUpdate(
        { _id: labId, status: previous },
        { status: targetStatus },
        { new: true }
    )
    if (!updated) {
        throw new LabConflictError(`Cannot ${action}: the lab's state just changed, try again`)
    }

    const message: JobMessage = {
        jobType: action,
        labId: lab._id.toString(),
        scenarioId: lab.scenarioId,
        timestamp: new Date().toISOString()
    }

    try {
        publishJob(message)
    } catch (err) {
        // The job never reached the queue: restore the status so the lab is not
        // left stuck in a transitional state nothing will ever finish.
        await Lab.findByIdAndUpdate(labId, { status: previous })
        throw err
    }
    logger.info({ labId, action, msg: 'Job published' })

    return updated
}
