import { z } from 'zod'

const schema = z.object({
    PORT: z.string().default('4000'),
    MONGO_URI: z.string().min(1),
    RABBITMQ_URI: z.string().min(1),
    NODE_ENV: z.enum(['development','production','test']).default('development'),

    // Where the lab registry is mounted inside the container.
    LABS_DIR: z.string().default('/app/labs'),

    // Which web origins may call this API from a browser (comma separated).
    // Any website you have open could otherwise talk to localhost:4000 and
    // start or destroy labs, so only the dashboard's own origin is allowed.
    CORS_ORIGINS: z
        .string()
        .default('http://localhost:3000,http://127.0.0.1:3000')
        .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean))
})

const parsed = schema.safeParse(process.env)

if (!parsed.success) {
    console.error('Invalid environment variables:', parsed.error.format())
    process.exit(1)
}

export const config = parsed.data
