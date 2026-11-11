import Dockerode from 'dockerode'
import { config } from '../config'

/**
 * Builds a Dockerode client from a DOCKER_HOST-style URL.
 *
 *   unix:///var/run/docker.sock    -> local socket
 *   tcp://host.docker.internal:2375 -> remote daemon over TCP
 *
 * Note: plain TCP to the Docker daemon is unauthenticated remote code
 * execution for anyone who can reach that port. Docker Desktop only listens on
 * localhost, which is why it is acceptable for local development.
 */
export function createDockerClient(hostUrl: string): Dockerode {
    if (hostUrl.startsWith('unix://')) {
        return new Dockerode({ socketPath: hostUrl.slice('unix://'.length) })
    }

    let url: URL
    try {
        url = new URL(hostUrl)
    } catch {
        throw new Error(`VULNLAB_DOCKER_HOST '${hostUrl}' is not a valid URL (expected tcp://host:port or unix:///path)`)
    }
    if (url.protocol !== 'tcp:' && url.protocol !== 'http:') {
        throw new Error(`VULNLAB_DOCKER_HOST '${hostUrl}' must start with tcp://, http:// or unix://`)
    }
    return new Dockerode({ host: url.hostname, port: Number(url.port || 2375), protocol: 'http' })
}

export const docker = createDockerClient(config.VULNLAB_DOCKER_HOST)
