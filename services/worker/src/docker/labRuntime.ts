import Dockerode from 'dockerode'
import { LoadedLab, LabService, loadLab, startOrder } from '@vulnlab/shared'
import { Lab, ILab, IEndpoint } from '../lab.model'
import { config } from '../config'
import { logger } from '../logger'
import { docker } from './client'
import { ensureImage } from './images'

// Everything a lab creates is tagged with these labels. Teardown finds a lab's
// containers and network by label instead of trusting IDs saved in MongoDB, so
// a half-failed deploy (or a lost database record) can never leave orphans.
const LABEL_LAB = 'vulnlab.lab'
const LABEL_SERVICE = 'vulnlab.service'

const networkName = (labId: string) => `vl-${labId}`
const containerName = (labId: string, service: string) => `vl-${labId}-${service}`
const seconds = (n: number) => n * 1_000_000_000 // Docker healthchecks use nanoseconds
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))

// ---------------------------------------------------------------------------
// Reading container logs for failure messages
// ---------------------------------------------------------------------------

/**
 * Docker multiplexes stdout/stderr into one stream, prefixing every frame with
 * an 8-byte header (stream type + payload length). Strip those so the text is
 * readable.
 */
function demuxLogs(buf: Buffer): string {
    if (buf.length < 8 || buf[0] > 2) return buf.toString('utf8') // not multiplexed
    const parts: string[] = []
    let i = 0
    while (i + 8 <= buf.length) {
        const size = buf.readUInt32BE(i + 4)
        parts.push(buf.subarray(i + 8, i + 8 + size).toString('utf8'))
        i += 8 + size
    }
    return parts.join('')
}

async function tailLogs(container: Dockerode.Container, lines = 20): Promise<string> {
    try {
        const buf = await container.logs({ stdout: true, stderr: true, tail: lines })
        return demuxLogs(buf).trim() || '(no output)'
    } catch {
        return '(could not read container logs)'
    }
}

// ---------------------------------------------------------------------------
// Starting one service and waiting until it is usable
// ---------------------------------------------------------------------------

async function createServiceContainer(
    labId: string,
    svc: LabService,
    image: string
): Promise<Dockerode.Container> {
    const exposedKey = svc.expose ? `${svc.expose.port}/tcp` : undefined
    const memory = svc.memoryMb ? svc.memoryMb * 1024 * 1024 : undefined

    return docker.createContainer({
        name: containerName(labId, svc.name),
        Image: image,
        Env: Object.entries(svc.env).map(([k, v]) => `${k}=${v}`),
        Labels: { [LABEL_LAB]: labId, [LABEL_SERVICE]: svc.name },
        ExposedPorts: exposedKey ? { [exposedKey]: {} } : undefined,
        Healthcheck: svc.healthcheck
            ? {
                  Test: ['CMD-SHELL', svc.healthcheck.cmd],
                  Interval: seconds(svc.healthcheck.intervalSeconds),
                  Timeout: seconds(svc.healthcheck.timeoutSeconds),
                  StartPeriod: seconds(svc.healthcheck.startPeriodSeconds),
                  Retries: svc.healthcheck.retries
              }
            : undefined,
        HostConfig: {
            NetworkMode: networkName(labId),
            // Published on one chosen host address (loopback by default) and a
            // random free port. Services without `expose` are not published at
            // all: they are only reachable from other services in the same lab.
            PortBindings: exposedKey
                ? { [exposedKey]: [{ HostIp: config.LAB_BIND_ADDRESS, HostPort: '0' }] }
                : undefined,
            // MemorySwap equal to Memory means "no swap": a hard cap.
            Memory: memory,
            MemorySwap: memory,
            RestartPolicy: { Name: 'no' },
            // Optional hardening a lab opts into in its manifest (all off by default).
            ReadonlyRootfs: svc.readOnlyRootfs || undefined,
            // A read-only root filesystem needs somewhere writable: in-memory tmpfs mounts.
            Tmpfs: svc.tmpfs.length ? Object.fromEntries(svc.tmpfs.map((p) => [p, ''])) : undefined,
            CapDrop: svc.capDrop.length ? svc.capDrop : undefined,
            SecurityOpt: svc.noNewPrivileges ? ['no-new-privileges:true'] : undefined,
            // For example 'host.docker.internal:host-gateway' to reach a service running on the host.
            ExtraHosts: svc.extraHosts.length ? svc.extraHosts : undefined
        },
        // The alias is what makes `PGHOST=postgres` work: other containers on
        // this network resolve the short service name to this container.
        NetworkingConfig: {
            EndpointsConfig: { [networkName(labId)]: { Aliases: [svc.name] } }
        }
    })
}

async function waitUntilReady(container: Dockerode.Container, svc: LabService): Promise<void> {
    const deadline = Date.now() + svc.startTimeoutSeconds * 1000

    while (Date.now() < deadline) {
        const info = await container.inspect()

        if (!info.State.Running) {
            throw new Error(
                `service '${svc.name}' exited with code ${info.State.ExitCode}. Last output:\n${await tailLogs(container)}`
            )
        }

        if (!svc.healthcheck) {
            // No way to ask the app if it is ready, so just confirm it survives
            // its first couple of seconds (catches immediate crashes).
            await sleep(1500)
            const again = await container.inspect()
            if (!again.State.Running) {
                throw new Error(
                    `service '${svc.name}' exited with code ${again.State.ExitCode}. Last output:\n${await tailLogs(container)}`
                )
            }
            return
        }

        const health = info.State.Health?.Status
        if (health === 'healthy') return
        if (health === 'unhealthy') {
            throw new Error(`service '${svc.name}' failed its healthcheck. Last output:\n${await tailLogs(container)}`)
        }
        await sleep(1000)
    }

    throw new Error(
        `service '${svc.name}' was not ready after ${svc.startTimeoutSeconds}s. Last output:\n${await tailLogs(container)}`
    )
}

async function readEndpoint(
    container: Dockerode.Container,
    svc: LabService
): Promise<IEndpoint & { protocol: 'http' | 'tcp' }> {
    const expose = svc.expose!
    const info = await container.inspect()
    const hostPort = info.NetworkSettings.Ports?.[`${expose.port}/tcp`]?.[0]?.HostPort
    if (!hostPort) {
        throw new Error(`service '${svc.name}' exposes port ${expose.port} but Docker did not publish it`)
    }

    // 0.0.0.0 is a bind address, not something you can browse to.
    const host = config.LAB_BIND_ADDRESS === '0.0.0.0' ? 'localhost' : config.LAB_BIND_ADDRESS
    return {
        service: svc.name,
        label: expose.label ?? svc.name,
        protocol: expose.protocol,
        url: expose.protocol === 'http' ? `http://${host}:${hostPort}` : `tcp://${host}:${hostPort}`
    }
}

// ---------------------------------------------------------------------------
// Deploy
// ---------------------------------------------------------------------------

async function deployLab(labId: string, loaded: LoadedLab): Promise<void> {
    const { manifest, dir } = loaded
    const lab = { id: manifest.metadata.id, version: manifest.metadata.version, dir }
    const services = manifest.docker?.services
    if (!services) {
        throw new Error(`lab '${lab.id}' has no docker section, so it cannot run on the Docker substrate`)
    }

    const ordered = startOrder(services)

    // 1. Images first. A broken Dockerfile should fail the deploy before we have
    //    created any network or container.
    const images = new Map<string, string>()
    for (const svc of ordered) {
        images.set(svc.name, await ensureImage(docker, lab, svc))
    }

    // 2. One private network per lab. Networks are isolated from each other by
    //    default, so a lab cannot reach another lab, MongoDB or RabbitMQ.
    logger.info({ labId, lab: lab.id, msg: 'Creating network' })
    const network = await docker.createNetwork({
        Name: networkName(labId),
        Driver: 'bridge',
        Labels: { [LABEL_LAB]: labId }
    })

    // 3. Start services in dependency order, each one ready before the next.
    const containerIds: string[] = []
    const endpoints: (IEndpoint & { protocol: 'http' | 'tcp' })[] = []
    for (const svc of ordered) {
        logger.info({ labId, service: svc.name, msg: 'Starting service' })
        const container = await createServiceContainer(labId, svc, images.get(svc.name)!)
        containerIds.push(container.id)
        await container.start()
        await waitUntilReady(container, svc)
        if (svc.expose) endpoints.push(await readEndpoint(container, svc))
    }

    // 4. Publish the result. The first HTTP endpoint becomes the main link.
    const primary = endpoints.find((e) => e.protocol === 'http') ?? endpoints[0]
    await Lab.findByIdAndUpdate(labId, {
        status: 'RUNNING',
        containerIds,
        networkId: network.id,
        endpoints: endpoints.map(({ service, label, url }) => ({ service, label, url })),
        accessUrl: primary?.url ?? null,
        failureReason: null,
        startedAt: new Date()
    })
    logger.info({ labId, accessUrl: primary?.url, msg: 'Lab is RUNNING' })
}

/**
 * Deploys a lab and records the outcome in MongoDB. Never throws: any failure
 * cleans up whatever was half-created and marks the lab FAILED with a reason.
 */
export async function provisionLab(labId: string, scenarioId: string): Promise<void> {
    try {
        const loaded = loadLab(config.LABS_DIR, scenarioId)
        await deployLab(labId, loaded)
    } catch (err) {
        logger.error({ labId, err, msg: 'Deployment failed' })
        await teardownLab(labId).catch((e) =>
            logger.warn({ labId, err: e, msg: 'Cleanup after failed deploy was incomplete' })
        )
        await markFailed(labId, errorMessage(err))
    }
}

// ---------------------------------------------------------------------------
// Teardown
// ---------------------------------------------------------------------------

function isNotFound(err: unknown): boolean {
    return (err as { statusCode?: number }).statusCode === 404
}

/**
 * Removes every container and the network that belong to a lab.
 *
 * Containers are removed with `force` (stop + remove in one step, which is much
 * faster for a reset) and `v` (also delete their anonymous volumes). The `v` is
 * what stops databases leaking a volume per lab, and it is also why a reset
 * gives you a fresh, re-seeded database.
 *
 * Throws if anything other than "already gone" goes wrong, so a lab is never
 * reported DESTROYED while its containers are still running.
 */
export async function teardownLab(
    labId: string,
    known: { containerIds?: string[]; networkId?: string } = {}
): Promise<void> {
    const problems: string[] = []
    const filters = { label: [`${LABEL_LAB}=${labId}`] }

    // Labelled resources, plus any IDs we recorded (covers labs created before
    // labels existed). Deduplicated so nothing is removed twice.
    const labelled = await docker.listContainers({ all: true, filters })
    const containerIds = new Set([...labelled.map((c) => c.Id), ...(known.containerIds ?? [])])

    await Promise.all(
        [...containerIds].map(async (id) => {
            try {
                await docker.getContainer(id).remove({ force: true, v: true })
            } catch (err) {
                if (!isNotFound(err)) problems.push(`container ${id.slice(0, 12)}: ${errorMessage(err)}`)
            }
        })
    )

    const networks = await docker.listNetworks({ filters })
    const networkIds = new Set([...networks.map((n) => n.Id), ...(known.networkId ? [known.networkId] : [])])
    for (const id of networkIds) {
        try {
            await docker.getNetwork(id).remove()
        } catch (err) {
            if (!isNotFound(err)) problems.push(`network ${id.slice(0, 12)}: ${errorMessage(err)}`)
        }
    }

    if (problems.length > 0) {
        throw new Error(`could not fully remove lab resources: ${problems.join('; ')}`)
    }
}

export async function markFailed(labId: string, reason: string): Promise<void> {
    await Lab.findByIdAndUpdate(labId, {
        status: 'FAILED',
        failureReason: reason.slice(0, 2000),
        accessUrl: null,
        endpoints: [],
        containerIds: []
    })
}

/** The container/network IDs a lab record knows about, in the form teardownLab() takes. */
export function resourcesOf(lab: ILab): { containerIds: string[]; networkId?: string } {
    return {
        containerIds: [...(lab.containerIds ?? []), ...(lab.containerId ? [lab.containerId] : [])],
        networkId: lab.networkId ?? undefined
    }
}

export { errorMessage }
