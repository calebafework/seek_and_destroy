import fs from 'fs'
import path from 'path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { LAB_ID_PATTERN, LabManifest } from './labManifest'

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
//
// Deliberately apart from lab.yaml. A manifest is read every time the
// dashboard lists labs; a walkthrough is only read when someone opens one, and
// keeping the spoilers in their own file means listing labs never has to
// filter them back out.

const StepSchema = z.object({
  // Markdown. The dashboard renders this as text, so no raw HTML here.
  text: z.string().min(1)
})

const ObjectiveWalkthroughSchema = z.object({
  id: z.string().min(1),
  // Revealed one at a time, in order, before any step. Nudges, not answers.
  hints: z.array(z.string().min(1)).default([]),
  // Revealed one at a time, in order, after the hints. The actual solution.
  steps: z.array(StepSchema).min(1)
})

export const WalkthroughSchema = z.object({
  apiVersion: z.literal('vulnlab.dev/v1'),
  kind: z.literal('Walkthrough'),
  labId: z.string().regex(LAB_ID_PATTERN),
  objectives: z.array(ObjectiveWalkthroughSchema)
})

export type Walkthrough = z.infer<typeof WalkthroughSchema>

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export class WalkthroughError extends Error {
  constructor(public readonly code: 'NOT_FOUND' | 'INVALID', message: string) {
    super(message)
    this.name = 'WalkthroughError'
  }
}

/**
 * Loads labs/<id>/walkthrough.yaml. Not every lab has one yet (an absent file
 * is NOT_FOUND, same as an absent lab), so callers can show "not written yet"
 * instead of an error.
 */
export function loadWalkthrough(labsDir: string, id: string): Walkthrough {
  if (!LAB_ID_PATTERN.test(id)) {
    throw new WalkthroughError('NOT_FOUND', `no such lab '${id}'`)
  }

  const file = path.join(labsDir, id, 'walkthrough.yaml')
  if (!fs.existsSync(file)) {
    throw new WalkthroughError('NOT_FOUND', `labs/${id} has no walkthrough.yaml yet`)
  }

  let raw: unknown
  try {
    raw = parseYaml(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    throw new WalkthroughError('INVALID', `labs/${id}/walkthrough.yaml is not valid YAML: ${(e as Error).message}`)
  }

  const parsed = WalkthroughSchema.safeParse(raw)
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    throw new WalkthroughError('INVALID', `labs/${id}/walkthrough.yaml is invalid: ${problems.join('; ')}`)
  }

  if (parsed.data.labId !== id) {
    throw new WalkthroughError(
      'INVALID',
      `labs/${id}/walkthrough.yaml: labId '${parsed.data.labId}' must match the folder name '${id}'`
    )
  }

  return parsed.data
}

/**
 * Cross-checks a loaded walkthrough against its lab's manifest: every real
 * objective should have a walkthrough entry, and a walkthrough should never
 * reference an objective id that does not exist (a stale entry after an
 * objective is renamed or removed). Returns problem strings; an empty array
 * means they match.
 */
export function checkWalkthroughCoverage(manifest: LabManifest, walkthrough: Walkthrough): string[] {
  const manifestIds = new Set(manifest.objectives.map((o) => o.id))
  const walkthroughIds = new Set(walkthrough.objectives.map((o) => o.id))
  const problems: string[] = []
  for (const id of manifestIds) {
    if (!walkthroughIds.has(id)) problems.push(`objective '${id}' has no walkthrough entry`)
  }
  for (const id of walkthroughIds) {
    if (!manifestIds.has(id)) problems.push(`walkthrough entry '${id}' does not match any objective in lab.yaml`)
  }
  return problems
}
