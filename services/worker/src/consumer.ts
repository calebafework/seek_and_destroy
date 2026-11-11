import amqplib from 'amqplib'
import { connectDB } from './db'
import { config } from './config'
import { logger } from './logger'
import { JobMessage } from '@vulnlab/shared'
import { docker } from './docker/client'
import { handleDeploy } from './handlers/deploy'
import { handleReset } from './handlers/reset'
import { handleDestroy } from './handlers/destroy'

async function start(): Promise<void> {
    try {
        await connectDB()

        // Fail fast with a useful message if the Docker daemon is unreachable.
        // This was the cause of the confusing "500 server error" during setup.
        try {
            await docker.ping()
            logger.info({ dockerHost: config.VULNLAB_DOCKER_HOST, msg: 'Docker daemon reachable' })
        } catch (err) {
            logger.error({
                err,
                dockerHost: config.VULNLAB_DOCKER_HOST,
                msg: 'Cannot reach the Docker daemon. Docker Desktop: enable "Expose daemon on tcp://localhost:2375". Linux: use the socket override, see README.'
            })
            process.exit(1)
        }

        const connection = await amqplib.connect(config.RABBITMQ_URI)
        const channel = await connection.createChannel()

        await channel.assertQueue('lab.jobs', { durable: true })

        // Take one job at a time. Without this, the worker grabs every queued
        // message at once and runs them concurrently, so two deploys of the same
        // lab could race on image builds and container names.
        await channel.prefetch(1)
        logger.info({ msg: 'worker connected to RabbitMQ' })

        channel.consume('lab.jobs', async (msg) => {
            if (!msg) return

            let job: JobMessage
            try {
                job = JSON.parse(msg.content.toString()) as JobMessage
            } catch (err) {
                // A message we can never parse will never succeed: drop it
                // instead of crashing and redelivering it forever.
                logger.error({ err, msg: 'Discarding unparseable job message' })
                channel.nack(msg, false, false)
                return
            }

            logger.info({ jobType: job.jobType, labId: job.labId, msg: 'Received job' })

            try {
                switch (job.jobType) {
                    case 'lab.deploy':
                        await handleDeploy(job)
                        break
                    case 'lab.reset':
                        await handleReset(job)
                        break
                    case 'lab.destroy':
                        await handleDestroy(job)
                        break
                    default:
                        logger.warn({ jobType: job.jobType, msg: 'Unknown job type, ignoring' })
                }
                channel.ack(msg)
            } catch (err) {
                // Handlers record their own failures, so reaching here means
                // something unexpected (for example MongoDB went away).
                logger.error({ err, jobType: job.jobType, labId: job.labId, msg: 'Job handler crashed' })
                channel.nack(msg, false, false)
            }
        })
    } catch (err) {
        logger.error({ err, msg: 'Failed to start worker' })
        process.exit(1)
    }
}

start()
