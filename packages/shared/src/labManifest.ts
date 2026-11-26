import fs from 'fs'
import path from 'path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Shared vocabulary
// ---------------------------------------------------------------------------

export const SCENARIO_CATEGORIES = [
  'api-security',
  'kubernetes',
  'cloud-infrastructure',
  'application',
  'llm'
] as const
export type ScenarioCategory = (typeof SCENARIO_CATEGORIES)[number]

export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

// Lab ids and service names are used as folder names, Docker names and DNS
// names, so they are restricted to a safe alphabet. This also blocks path
// traversal: an id from a URL can never contain '/' or '..'.
export const LAB_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/

// ---------------------------------------------------------------------------
// Schema: what a lab author is allowed to write in lab.yaml
// ---------------------------------------------------------------------------

function isSafeRelativePath(p: string): boolean {
  if (path.posix.isAbsolute(p) || path.win32.isAbsolute(p)) return false
  return !p.split(/[\\/]+/).includes('..')
}

const SafeRelativePath = z
  .string()
  .min(1)
  .refine(isSafeRelativePath, { message: 'must be a relative path that stays inside the lab folder' })

// YAML turns `PORT: 3000` into a number and `DEBUG: true` into a boolean, but
// container environment variables are always strings, so normalise them.
const EnvValue = z.union([z.string(), z.number(), z.boolean()]).transform(String)

const HealthcheckSchema = z.object({
  cmd: z.string().min(1),
  intervalSeconds: z.number().int().positive().default(2),
  timeoutSeconds: z.number().int().positive().default(3),
  startPeriodSeconds: z.number().int().min(0).default(0),
  retries: z.number().int().positive().default(30)
})

// Container hardening a lab can opt into. Everything defaults to "off", so labs
// that do not mention these behave exactly as they always did.
const AbsolutePath = z
  .string()
  .regex(/^\/[^\0]*$/, 'must be an absolute path')
  .refine((p) => !p.split('/').includes('..'), { message: "must not contain '..'" })

const CapabilityName = z.string().regex(/^[A-Z][A-Z0-9_]*$/, 'use an uppercase capability name such as ALL or NET_RAW')

const ExtraHost = z.string().regex(/^[A-Za-z0-9.-]+:[A-Za-z0-9.:-]+$/, "use 'name:ip' or 'name:host-gateway'")

const ServiceSchema = z
  .object({
    name: z.string().regex(LAB_ID_PATTERN, 'use lowercase letters, digits and dashes'),
    image: z.string().min(1).optional(),
    build: z
      .object({
        context: SafeRelativePath.default('.'),
        dockerfile: SafeRelativePath.optional()
      })
      .optional(),
    env: z.record(z.string(), EnvValue).default({}),
    dependsOn: z.array(z.string()).default([]),
    memoryMb: z.number().int().positive().optional(),
    expose: z
      .object({
        port: z.number().int().min(1).max(65535),
        protocol: z.enum(['http', 'tcp']).default('http'),
        label: z.string().optional()
      })
      .optional(),
    healthcheck: HealthcheckSchema.optional(),
    readOnlyRootfs: z.boolean().default(false),
    tmpfs: z.array(AbsolutePath).default([]),
    capDrop: z.array(CapabilityName).default([]),
    noNewPrivileges: z.boolean().default(false),
    extraHosts: z.array(ExtraHost).default([]),
    startTimeoutSeconds: z.number().int().positive().default(90)
  })
  .refine((s) => Boolean(s.image) !== Boolean(s.build), {
    message: "set exactly one of 'image' (pull) or 'build' (build from the lab folder)"
  })

export type LabService = z.infer<typeof ServiceSchema>

const DockerSchema = z
  .object({
    unavailableObjectives: z.array(z.string()).default([]),
    services: z.array(ServiceSchema).min(1)
  })
  .superRefine((docker, ctx) => {
    // Track whether the cheap checks passed, so we only look for dependency
    // cycles when every reference is known to point at a real service.
    let referencesOk = true
    const names = new Set<string>()

    for (const s of docker.services) {
      if (names.has(s.name)) {
        referencesOk = false
        ctx.addIssue({ code: 'custom', message: `duplicate service name '${s.name}'` })
      }
      names.add(s.name)
    }
    for (const s of docker.services) {
      for (const dep of s.dependsOn) {
        if (!names.has(dep)) {
          referencesOk = false
          ctx.addIssue({ code: 'custom', message: `service '${s.name}' depends on unknown service '${dep}'` })
        }
      }
    }

    if (referencesOk) {
      try {
        startOrder(docker.services)
      } catch (e) {
        ctx.addIssue({ code: 'custom', message: (e as Error).message })
      }
    }
  })

const MetadataSchema = z
  .object({
    id: z.string().regex(LAB_ID_PATTERN, 'use lowercase letters, digits and dashes'),
    name: z.string().min(1),
    // YAML parses `1.0` as a number, so accept both and store a string.
    version: z.union([z.string(), z.number()]).transform(String),
    // Optional on purpose: a lab does not have to claim a difficulty.
    difficulty: z.enum(DIFFICULTIES).optional(),
    category: z.enum(SCENARIO_CATEGORIES).default('application'),
    estimatedMinutes: z.number().int().positive().optional(),
    summary: z.string().default(''),
    tags: z.array(z.string()).default([])
  })
  .passthrough()

// Objectives in a manifest may carry answers (flag, verify, proof). We keep
// them out of the typed shape and never forward them to the dashboard.
const ObjectiveSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    points: z.number().optional()
  })
  .passthrough()

// passthrough() everywhere above: the original bundle contract also carries
// kind/Helm fields (images, runtime, lifecycle, scoring, vulnerabilities) that
// the Docker substrate ignores. Unknown keys are allowed, not rejected.
export const LabManifestSchema = z
  .object({
    apiVersion: z.literal('vulnlab.dev/v1'),
    kind: z.literal('Lab'),
    metadata: MetadataSchema,
    objectives: z.array(ObjectiveSchema).default([]),
    docker: DockerSchema.optional()
  })
  .passthrough()

export type LabManifest = z.infer<typeof LabManifestSchema>

// ---------------------------------------------------------------------------
// Dependency ordering
// ---------------------------------------------------------------------------

/**
 * Returns services in an order where every service appears after the services
 * it depends on. Throws on a cycle or an unknown dependency.
 */
export function startOrder<T extends { name: string; dependsOn: string[] }>(services: T[]): T[] {
  const byName = new Map(services.map((s) => [s.name, s]))
  const done = new Set<string>()
  const visiting: string[] = []
  const ordered: T[] = []

  const visit = (name: string, requiredBy?: string): void => {
    if (done.has(name)) return
    const svc = byName.get(name)
    if (!svc) throw new Error(`service '${requiredBy}' depends on unknown service '${name}'`)
    if (visiting.includes(name)) {
      throw new Error(`dependency cycle: ${[...visiting, name].join(' -> ')}`)
    }
    visiting.push(name)
    for (const dep of svc.dependsOn) visit(dep, name)
    visiting.pop()
    done.add(name)
    ordered.push(svc)
  }

  for (const s of services) visit(s.name)
  return ordered
}

// ---------------------------------------------------------------------------
// Loading labs from disk
// ---------------------------------------------------------------------------

export class LabError extends Error {
  constructor(public readonly code: 'NOT_FOUND' | 'INVALID', message: string) {
    super(message)
    this.name = 'LabError'
  }
}

export interface LoadedLab {
  manifest: LabManifest
  /** Absolute path of the lab folder. Build contexts resolve relative to this. */
  dir: string
}

export function loadLab(labsDir: string, id: string): LoadedLab {
  if (!LAB_ID_PATTERN.test(id)) {
    throw new LabError('NOT_FOUND', `no such lab '${id}'`)
  }

  const dir = path.join(labsDir, id)
  const file = path.join(dir, 'lab.yaml')
  if (!fs.existsSync(file)) {
    throw new LabError('NOT_FOUND', `no such lab '${id}'`)
  }

  let raw: unknown
  try {
    raw = parseYaml(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    throw new LabError('INVALID', `labs/${id}/lab.yaml is not valid YAML: ${(e as Error).message}`)
  }

  const parsed = LabManifestSchema.safeParse(raw)
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    throw new LabError('INVALID', `labs/${id}/lab.yaml is invalid: ${problems.join('; ')}`)
  }

  if (parsed.data.metadata.id !== id) {
    throw new LabError(
      'INVALID',
      `labs/${id}/lab.yaml: metadata.id '${parsed.data.metadata.id}' must match the folder name '${id}'`
    )
  }

  return { manifest: parsed.data, dir }
}

/** Resolve a path from a manifest and refuse anything that leaves the lab folder. */
export function resolveInside(base: string, relative: string): string {
  const root = path.resolve(base)
  const full = path.resolve(root, relative)
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new LabError('INVALID', `path '${relative}' escapes the lab folder`)
  }
  return full
}

// ---------------------------------------------------------------------------
// What the dashboard is allowed to see
// ---------------------------------------------------------------------------

export interface LabSummary {
  id: string
  name: string
  version: string
  difficulty?: Difficulty
  category: ScenarioCategory
  estimatedMinutes?: number
  summary: string
  tags: string[]
  deployable: boolean
  unavailableReason?: string
  objectives: { id: string; name: string; points?: number; available: boolean }[]
}

/**
 * Builds the public view of a lab. Deliberately an allow-list: flags, proofs,
 * the vulnerability inventory and service topology never leave the server.
 */
export function toSummary(manifest: LabManifest): LabSummary {
  const unavailable = new Set(manifest.docker?.unavailableObjectives ?? [])
  const deployable = Boolean(manifest.docker)
  return {
    id: manifest.metadata.id,
    name: manifest.metadata.name,
    version: manifest.metadata.version,
    difficulty: manifest.metadata.difficulty,
    category: manifest.metadata.category,
    estimatedMinutes: manifest.metadata.estimatedMinutes,
    summary: manifest.metadata.summary,
    tags: manifest.metadata.tags,
    deployable,
    unavailableReason: deployable
      ? undefined
      : 'This lab needs the Kubernetes (kind) substrate, which vulnlab does not support yet.',
    objectives: manifest.objectives.map((o) => ({
      id: o.id,
      name: o.name,
      points: o.points,
      available: deployable && !unavailable.has(o.id)
    }))
  }
}

export function listLabs(labsDir: string): {
  labs: LabSummary[]
  invalid: { id: string; error: string }[]
} {
  const labs: LabSummary[] = []
  const invalid: { id: string; error: string }[] = []

  if (!fs.existsSync(labsDir)) return { labs, invalid }

  for (const entry of fs.readdirSync(labsDir, { withFileTypes: true })) {
    if (!LAB_ID_PATTERN.test(entry.name)) continue
    // statSync follows symlinks (a lab folder may be a symlink to a cloned repo);
    // a Dirent from readdir does not, and would report a symlink as "not a directory".
    const labPath = path.join(labsDir, entry.name)
    if (!fs.statSync(labPath, { throwIfNoEntry: false })?.isDirectory()) continue
    if (!fs.existsSync(path.join(labPath, 'lab.yaml'))) continue
    try {
      labs.push(toSummary(loadLab(labsDir, entry.name).manifest))
    } catch (e) {
      // One broken lab must not take the whole dashboard down.
      invalid.push({ id: entry.name, error: (e as Error).message })
    }
  }

  labs.sort((a, b) => a.name.localeCompare(b.name))
  return { labs, invalid }
}
