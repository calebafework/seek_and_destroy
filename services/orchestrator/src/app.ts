import express, { Request, Response, NextFunction } from 'express'
import cors from 'cors'
import { labRouter } from "./domain/lab/lab.routes"
import { logger } from './logger'

export const app = express()

app.use(cors())
app.use(express.json())

app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' })
})

app.use('/labs', labRouter)

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err, msg: 'Unhandled error'})
    res.status(500).json({ error: 'Internal server error'})
})