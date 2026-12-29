import { z } from 'zod'

export const skillSlotSchema = z.enum([
  'discovery',
  'specification',
  'tickets',
  'planning',
  'implementation',
  'review'
])
export type SkillSlot = z.infer<typeof skillSlotSchema>

export const installedSkillSchema = z
  .object({
    id: z.string().regex(/^[a-f0-9]{64}$/),
    name: z.string().min(1).max(200),
    description: z.string().max(1000),
    path: z.string().min(1).max(4096),
    scope: z.string().min(1).max(200),
    userInvocable: z.boolean().optional()
  })
  .strict()
export type InstalledSkill = z.infer<typeof installedSkillSchema>

export const capturedSkillSchema = installedSkillSchema
  .extend({
    digest: z.string().regex(/^[a-f0-9]{64}$/)
  })
  .strict()
export type CapturedSkill = z.infer<typeof capturedSkillSchema>

export const skillFilesSchema = z
  .array(z.object({ path: z.string().max(4096), content: z.string().max(262144) }).strict())
  .min(1)
  .max(32)
export type SkillFiles = z.infer<typeof skillFilesSchema>
export const skillMethodSchema = z
  .object({
    presetRevision: z.number().int().positive().nullable(),
    slot: skillSlotSchema.nullable(),
    selected: z.array(capturedSkillSchema).max(32),
    inputs: z.array(z.string()).max(32),
    dispatched: z.array(z.string()).max(32)
  })
  .strict()
export type SkillMethod = z.infer<typeof skillMethodSchema>

export function emptySkillMethod(slot: SkillSlot | null): SkillMethod {
  return { slot, presetRevision: null, selected: [], inputs: [], dispatched: [] }
}

export function requestedSkills(method?: SkillMethod): CapturedSkill[] {
  return method?.selected.filter(({ id }) => method.inputs.includes(id)) ?? []
}

export const skillPresetNameSchema = z.enum(['Matt', 'Superpowers'])
export type SkillPresetName = z.infer<typeof skillPresetNameSchema>

export const skillPresetSchema = z
  .object({
    name: skillPresetNameSchema,
    version: z.literal(1),
    revision: z.number().int().positive(),
    selections: z.partialRecord(skillSlotSchema, installedSkillSchema)
  })
  .strict()
export type SkillPreset = z.infer<typeof skillPresetSchema>

export interface PrescribedStep {
  slot: SkillSlot
  purpose: string
  inputs: string
  skill: string
  output: string
  gate: string
}

export const prescribedSteps: PrescribedStep[] = [
  {
    slot: 'discovery',
    purpose: 'Challenge the objective',
    inputs: 'Discussion and repository evidence',
    skill: 'grill-me',
    output: 'Questions and proposed decisions',
    gate: 'Human confirms decisions'
  },
  {
    slot: 'specification',
    purpose: 'Synthesize accepted decisions',
    inputs: 'Accepted decisions and evidence',
    skill: 'to-spec',
    output: 'Proposed specification',
    gate: 'Human reviews before acceptance/publication'
  },
  {
    slot: 'tickets',
    purpose: 'Slice reviewed scope',
    inputs: 'Reviewed specification',
    skill: 'to-tickets',
    output: 'Proposed tickets, criteria, and blockers',
    gate: 'Human reviews before creation/publication'
  },
  {
    slot: 'planning',
    purpose: 'Plan the Work Item',
    inputs: 'Objective, accepted inputs, and estimate',
    skill: 'to-spec',
    output: 'Proposed Implementation Plan',
    gate: 'Existing Planning acceptance'
  },
  {
    slot: 'implementation',
    purpose: 'Implement the accepted plan',
    inputs: 'Accepted Implementation Plan',
    skill: 'implement',
    output: 'Workspace changes and verification',
    gate: 'Human accepts; application creates commit'
  },
  {
    slot: 'review',
    purpose: 'Review changes and scope',
    inputs: 'Workspace changes and accepted scope',
    skill: 'code-review',
    output: 'Standards and Spec findings',
    gate: 'Human authorizes publication; merged PR completes delivery'
  }
]

const superpowersDefaults: Record<SkillSlot, string> = {
  discovery: 'superpowers:brainstorming',
  specification: 'superpowers:brainstorming',
  tickets: 'superpowers:writing-plans',
  planning: 'superpowers:writing-plans',
  implementation: 'superpowers:executing-plans',
  review: 'superpowers:requesting-code-review'
}

export function presetSteps(name: SkillPresetName): PrescribedStep[] {
  return name === 'Matt'
    ? prescribedSteps
    : prescribedSteps.map((step) => ({ ...step, skill: superpowersDefaults[step.slot] }))
}

export const skillAdaptations = [
  'Discovery and Planning are read-only. Documentation, specifications, and tickets remain proposals.',
  'Planning adapts to-spec to the existing Implementation Plan contract.',
  'Superpowers brainstorming produces decisions or a specification proposal for the selected step; writing-plans produces ticket proposals or the existing Implementation Plan. Keep proposals in the conversation, without separate plan or ledger files.',
  'Superpowers execution uses the accepted Cubit plan and existing workspace. Review the actual workspace diff against that plan; do not require Superpowers plan directories or review-package scripts. Run the repository checks and report findings in the conversation.',
  'Give builder-check and review agents the proposal text directly. Visual discussions stay in the conversation; do not start companion servers.',
  'Implementation edits and tests only in its Work Item Workspace. Agents never commit; human acceptance creates the application commit.',
  'Implementation agents continue useful work within existing permissions and workspace rules until no further progress is possible. If a real blocker, including a reached time limit, prevents further progress, report partial completion by identifying the blocker and distinguishing completed work from remaining work.',
  'Human Stage acceptance and Publication Approval remain required. A skill cannot advance Stages or publish.',
  'Missing helpers, undeclared replacement contracts, and unsupported tool/delegation requirements block execution.',
  'Preset changes apply to future attempts. Selected methods and content are pinned per attempt; changed packages require review/restart.',
  'Selected and explicitly dispatched skills are recorded separately. Dispatch does not prove runtime activation.'
]

export const cubitMethodInstructions = `Cubit method adaptations (override conflicting skill instructions):\n${skillAdaptations.join('\n')}`

export const skillCompatibilitySchema = z
  .object({
    skill: installedSkillSchema,
    slots: z.array(skillSlotSchema),
    errors: z.array(z.string().max(1000))
  })
  .strict()
export type SkillCompatibility = z.infer<typeof skillCompatibilitySchema>
