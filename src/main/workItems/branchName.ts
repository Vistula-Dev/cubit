import { z } from 'zod'
import { promptTasks } from '../conversations/prompts/promptTasks.ts'
import { WorkspaceGitError } from '../repository/WorkspaceGitError.ts'

export const MAX_BRANCH_NAME_LENGTH = 54

const digitRequirementSchema = z.object({
  quote: z.string(),
  file: z.string().optional()
})

const branchNameProposalSchema = z.object({
  branch: z.string(),
  digitRequirement: digitRequirementSchema.nullish()
})

export type DigitRequirement = z.infer<typeof digitRequirementSchema>
export type BranchNameProposal = z.infer<typeof branchNameProposalSchema>

export interface BranchNameRequest {
  projectId: string
  cwd: string
  prompt: string
}

export type BranchNameGenerator = (request: BranchNameRequest) => Promise<string>

const lengthErrorPattern =
  /(?:file\s*name|filename|name|path)\s+too\s+long|ENAMETOOLONG|cannot\s+create\s+directory.*too\s+long/i

function stripCodeFence(response: string): string {
  const trimmed = response.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  return fenced ? fenced[1].trim() : trimmed
}

function statesDigitRequirement(quote: string): boolean {
  return (
    Boolean(quote.trim()) &&
    /\b(?:must|required?|requires?|include|contain|prefix|start\s+with|use|format)\b/i.test(
      quote
    ) &&
    /[0-9]|\b(?:digits?|numbers?|numeric|issue|ticket|id|key)\b|<[^>]*\b(?:id|num|number|ticket|issue)\b[^>]*>/i.test(
      quote
    ) &&
    !/\b(?:no|not|never|avoid|without|optional|forbid|prohibit)\b/i.test(quote)
  )
}

export function normalizeBranchName(value: string, allowDigits = false): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(allowDigits ? /$^/ : /[0-9]+/g, '-')
    .split('/')
    .map((part) => part.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .join('/')
}

export function shortenBranchName(name: string): string | null {
  const shortened = name.replace(/-[^-\x2f]+$/, '')
  return shortened === name ? null : shortened
}

/** Bounds a normalized branch name, preferring whole-word removal before slicing a long segment. */
export function boundBranchName(name: string, maxLength = MAX_BRANCH_NAME_LENGTH): string {
  let current = name
  while (current.length > maxLength) {
    const shortened = shortenBranchName(current)
    if (!shortened) break
    current = shortened
  }
  if (current.length <= maxLength) return current
  return current.slice(0, maxLength).replace(/[-/]+$/g, '') || 'implementation'
}

export function fallbackBranchName(title: string): string {
  return boundBranchName(
    `cubit/${normalizeBranchName(title).replaceAll('/', '-') || 'implementation'}`
  )
}

export function buildBranchNamePrompt(title: string, projectInstructions: string): string {
  return `${promptTasks.branchName} related to the Work Item title (prefer 2-5 short words, under ${MAX_BRANCH_NAME_LENGTH} characters). Read repository branch naming instructions, including applicable AGENTS.md and CONTRIBUTING files. A nonempty Project override takes priority over repository format instructions. Use the cubit/ namespace when consistent with the applicable instructions. Use lowercase Latin letters and hyphens, ignoring non-Latin characters; slash may separate namespace components. Use digits only if the applicable instructions require them. Return ONLY JSON without Markdown fences: {"branch":"name", "digitRequirement":null} when digits are not required, or {"branch":"name", "digitRequirement":{"quote":"exact excerpt requiring digits", "file":"repository-relative instruction file"}} when they are required. For a Project override, quote it exactly and omit file. Do not change files or interact with remotes.\n\nProject branch instructions:\n${projectInstructions || '(none)'}\n\nWork Item title:\n${title}`
}

/** Parses, verifies digit-requirement citations, normalizes, and bounds a model-proposed name. */
export async function parseGeneratedBranchName(
  response: string,
  projectInstructions: string,
  readRepositoryInstruction: (path: string) => Promise<string | null>
): Promise<string | null> {
  try {
    const parsed = branchNameProposalSchema.safeParse(JSON.parse(stripCodeFence(response)))
    if (!parsed.success) return null
    const rawBranch = parsed.data.branch.trim()
    if (!rawBranch || /[^\p{L}\p{M}0-9\x2f-]/u.test(rawBranch)) return null
    let allowDigits = false
    const { digitRequirement } = parsed.data
    if (
      /[0-9]/.test(rawBranch) &&
      digitRequirement &&
      statesDigitRequirement(digitRequirement.quote)
    ) {
      const source = projectInstructions.trim()
        ? projectInstructions
        : digitRequirement.file
          ? await readRepositoryInstruction(digitRequirement.file).catch(() => null)
          : null
      allowDigits = Boolean(source?.includes(digitRequirement.quote))
    }
    const normalized = normalizeBranchName(rawBranch, allowDigits)
    return normalized ? boundBranchName(normalized) : null
  } catch {
    return null
  }
}

/** Retries only length failures and only by dropping complete trailing words. */
export async function createWorkspaceBranch(
  initialName: string,
  branches: string[],
  location: (branch: string) => string,
  add: (branch: string, path: string) => Promise<void>
): Promise<{ branch: string; path: string }> {
  let name = initialName
  while (true) {
    let branch = name
    for (let suffix = 2; branches.includes(branch); suffix++) branch = `${name}-${suffix}`
    const path = location(branch)
    try {
      await add(branch, path)
      return { branch, path }
    } catch (error) {
      const details = error instanceof Error ? error.message : ''
      const shortened = shortenBranchName(name)
      if (!lengthErrorPattern.test(details) || !shortened)
        throw new WorkspaceGitError('create the Workspace', error)
      name = shortened
    }
  }
}
