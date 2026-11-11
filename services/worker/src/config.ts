import { z } from 'zod'

const schema = z.object({
    MONGO_URI: z.string().min(1),
    RABBITMQ_URI: z.string().min(1),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

    // Where the lab registry is mounted inside the worker container.
    LABS_DIR: z.string().default('/app/labs'),

    // How the worker reaches the Docker daemon that will run the labs.
    //   tcp://host.docker.internal:2375   Docker Desktop (Windows/macOS) with
    //                                     "Expose daemon on tcp://localhost:2375" enabled
    //   unix:///var/run/docker.sock       Linux (mount the socket, see docker-compose.socket.yml)
    VULNLAB_DOCKER_HOST: z.string().default('tcp://host.docker.internal:2375'),

    // Which host address lab ports are published on. 127.0.0.1 keeps the
    // deliberately-vulnerable apps reachable only from this machine. Set to
    // 0.0.0.0 only if you attack from another VM and understand the exposure.
    LAB_BIND_ADDRESS: z.string().default('127.0.0.1'),

    // Rebuild lab images even if a cached one exists (useful while editing a lab).
    FORCE_REBUILD: z.enum(['true', 'false']).default('false').transform((v) => v === 'true')
})

const parsed = schema.safeParse(process.env)

if (!parsed.success) {
    console.error('Invalid environment variables:', parsed.error.format())
    process.exit(1)
}

export const config = parsed.data
