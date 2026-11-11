import fs from 'fs'
import path from 'path'
import Dockerode from 'dockerode'
import { pack } from 'tar-fs'
import { LabService, resolveInside } from '@vulnlab/shared'
import { config } from '../config'
import { logger } from '../logger'

interface ProgressEvent {
    error?: string
    errorDetail?: { message?: string }
    stream?: string
    status?: string
}

/**
 * Waits for a pull/build progress stream to finish.
 *
 * Docker does not fail the HTTP request when a build step breaks or an image
 * cannot be pulled: it reports the error as an event inside the stream and
 * then ends the stream normally. followProgress() alone would therefore call a
 * failed build a success, so we scan the events for errors ourselves.
 */
function waitForStream(docker: Dockerode, stream: NodeJS.ReadableStream): Promise<void> {
    return new Promise((resolve, reject) => {
        docker.modem.followProgress(stream, (err: Error | null, events: ProgressEvent[]) => {
            if (err) return reject(err)
            const failed = events.find((e) => e.error || e.errorDetail)
            if (failed) return reject(new Error(failed.errorDetail?.message ?? failed.error))
            resolve()
        })
    })
}

async function imageExists(docker: Dockerode, ref: string): Promise<boolean> {
    try {
        await docker.getImage(ref).inspect()
        return true
    } catch (err) {
        if ((err as { statusCode?: number }).statusCode === 404) return false
        throw err
    }
}

function pullImage(docker: Dockerode, ref: string): Promise<void> {
    return new Promise((resolve, reject) => {
        docker.pull(ref, (err: Error | null, stream: NodeJS.ReadableStream) => {
            if (err) return reject(err)
            waitForStream(docker, stream).then(resolve, reject)
        })
    })
}

/** Image tags may only contain letters, digits, '_', '.' and '-'. */
function imageTag(labId: string, serviceName: string, version: string): string {
    return `vulnlab/${labId}-${serviceName}:${version.replace(/[^A-Za-z0-9_.-]/g, '-')}`
}

async function buildImage(
    docker: Dockerode,
    tag: string,
    labDir: string,
    build: NonNullable<LabService['build']>
): Promise<void> {
    // resolveInside() refuses contexts whose *path* leaves the lab folder. Then
    // resolve symlinks and check again, so a symlink cannot be used to smuggle
    // in files from elsewhere, and a lab folder that is itself a symlink still
    // builds correctly (tar-fs would otherwise pack an empty context).
    const logicalDir = resolveInside(labDir, build.context)
    const realLab = fs.realpathSync(labDir)
    const contextDir = fs.realpathSync(logicalDir)
    if (contextDir !== realLab && !contextDir.startsWith(realLab + path.sep)) {
        throw new Error(`build context '${build.context}' resolves outside the lab folder`)
    }

    // The build context is streamed to the daemon as a tarball over the API, so
    // the daemon never needs access to this container's filesystem.
    const context = pack(contextDir, {
        ignore: (name: string) => {
            const rel = path.relative(contextDir, name)
            return /(^|[\\/])(node_modules|\.git)([\\/]|$)/.test(rel)
        }
    })

    const stream = await docker.buildImage(context, {
        t: tag,
        dockerfile: build.dockerfile ?? 'Dockerfile',
        rm: true,
        forcerm: true
    })
    await waitForStream(docker, stream)
}

/**
 * Makes sure the image a service needs exists locally and returns its name.
 *   - `image:` services are pulled once and then reused.
 *   - `build:` services are built from the lab folder and cached under a tag
 *     that includes the lab version (bump the version to force a rebuild, or
 *     set FORCE_REBUILD=true while developing a lab).
 */
export async function ensureImage(
    docker: Dockerode,
    lab: { id: string; version: string; dir: string },
    service: LabService
): Promise<string> {
    try {
        if (service.image) {
            if (await imageExists(docker, service.image)) return service.image
            logger.info({ lab: lab.id, service: service.name, image: service.image, msg: 'Pulling image' })
            await pullImage(docker, service.image)
            return service.image
        }

        // The schema guarantees exactly one of image/build, so build is set here.
        const tag = imageTag(lab.id, service.name, lab.version)
        if (!config.FORCE_REBUILD && (await imageExists(docker, tag))) return tag
        logger.info({ lab: lab.id, service: service.name, tag, msg: 'Building image' })
        await buildImage(docker, tag, lab.dir, service.build!)
        return tag
    } catch (err) {
        const action = service.image ? `pulling image '${service.image}'` : 'building the image'
        throw new Error(`${action} for service '${service.name}' failed: ${err instanceof Error ? err.message : String(err)}`)
    }
}
