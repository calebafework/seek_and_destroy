import mongoose, { Schema, Document } from "mongoose"
import { LabStatus } from '@vulnlab/shared'

export interface IEndpoint {
    service: string
    label: string
    url: string
}

export interface ILab extends Document {
    scenarioId: string
    status: LabStatus
    // First HTTP endpoint of the lab (what the dashboard's "open" link uses).
    accessUrl?: string | null
    // Every published port of the lab (a lab can expose more than one).
    endpoints?: IEndpoint[]
    containerIds?: string[]
    // Legacy single-container field from before multi-service labs. Still read
    // during teardown so old labs can be cleaned up.
    containerId?: string
    networkId?: string
    // Why the lab is FAILED, in plain text, shown on the dashboard.
    failureReason?: string | null
    startedAt?: Date
    createdAt?: Date
    updatedAt?: Date
}

const EndpointSchema = new Schema<IEndpoint>(
    {
        service: String,
        label: String,
        url: String
    },
    { _id: false }
)

const LabSchema = new Schema<ILab>(
    {
        scenarioId: { type: String, required: true },
        status: {
            type: String,
            enum: ['PENDING', 'DEPLOYING', 'RUNNING', 'RESETTING', 'DESTROYING', 'DESTROYED', 'FAILED'],
            default: 'PENDING'
        },
        accessUrl: String,
        endpoints: { type: [EndpointSchema], default: [] },
        containerIds: { type: [String], default: [] },
        containerId: String,
        networkId: String,
        failureReason: String,
        startedAt: Date
    },
    { timestamps: true }
)

export const Lab = mongoose.model<ILab>('Lab', LabSchema)
