import { createHash } from 'node:crypto'
import { open, realpath } from 'node:fs/promises'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import { isNativeError } from 'node:util/types'
import {
  prescribedSteps,
  skillSlotSchema,
  type InstalledSkill,
  type CapturedSkill,
  type SkillSlot,
  type SkillMethod
} from '../../shared/skillMethods.ts'

const declarationSchema = z
  .object({
    slots: z.array(skillSlotSchema).max(6),
    helpers: z.array(z.string().min(1).max(200)).max(16).default([]),
    tools: z.array(z.string().min(1).max(200)).max(16).default([]),
    runtime: z.literal('codex').default('codex'),
    support: z.array(z.string().min(1).max(4096)).max(31).default([])
  })
  .strict()
type Declaration = z.infer<typeof declarationSchema>

const curated: Record<string, { helpers: string[]; tools: string[] }> = {
  'grill-me': { helpers: ['grilling'], tools: [] },
  grilling: { helpers: [], tools: ['delegation'] },
  'to-spec': { helpers: [], tools: [] },
  'to-tickets': { helpers: [], tools: [] },
  implement: { helpers: ['tdd', 'code-review'], tools: [] },
  tdd: { helpers: [], tools: [] },
  'code-review': { helpers: [], tools: ['delegation'] }
}

export function skillIdentity(scope: string, path: string): string {
  return digest(JSON.stringify([scope, path]))
}

function digest(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

function inside(root: string, path: string): boolean {
  const local = relative(root, path)
  return !!local && !isAbsolute(local) && local !== '..' && !local.startsWith(`..${sep}`)
}

async function boundedRead(root: string, path: string, remaining: number): Promise<string> {
  const canonical = await realpath(path)
  if (!inside(root, path) || !inside(root, canonical))
    throw new Error('Skill package reference escapes its package boundary.')
  if (
    [path, canonical].some(
      (filePath) =>
        relative(root, filePath)
          .split(/[\\/]/)
          .some(
            (part) =>
              part.startsWith('.') || /^(credentials|secrets?|tokens?)(?:[.-]|$)/i.test(part)
          ) ||
        !['.md', '.txt', '.json', '.ts', '.js', '.mjs', '.py', '.sh'].includes(
          extname(filePath).toLowerCase()
        )
    )
  )
    throw new Error('Skill package references unsupported or sensitive content.')
  const file = await open(path, 'r')
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > remaining)
      throw new Error('Skill package exceeds its content limit (256 KiB).')
    const buffer = Buffer.alloc(remaining + 1)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    if (bytesRead > remaining) throw new Error('Skill package exceeds its content limit (256 KiB).')
    const content = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead))
    if (content.includes('\0')) throw new Error('Skill package contains binary content.')
    return content
  } finally {
    await file.close()
  }
}

async function capture(
  skill: InstalledSkill
): Promise<{ captured: CapturedSkill; declaration: Declaration | null }> {
  const root = await realpath(dirname(skill.path))
  const manifest = resolve(root, 'cubit-skill.json')
  let declaration: Declaration | null = null
  try {
    declaration = declarationSchema.parse(JSON.parse(await boundedRead(root, manifest, 16_384)))
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
  }
  const queue = [
    resolve(skill.path),
    ...(declaration ? [manifest, ...declaration.support.map((path) => resolve(root, path))] : [])
  ]
  const files: CapturedSkill['files'] = []
  const visited = new Set<string>()
  let remaining = 262_144
  while (queue.length) {
    const path = queue.shift()!
    if (visited.has(path)) continue
    if (visited.size === 32) throw new Error('Skill package exceeds its file limit (32).')
    visited.add(path)
    const content = await boundedRead(root, path, remaining)
    remaining -= Buffer.byteLength(content)
    files.push({ path, content })
    if (extname(path).toLowerCase() === '.md') {
      for (const match of content.matchAll(/\[[^\]]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)) {
        const reference = match[1]
        if (/^(?:https?:|mailto:|#)/i.test(reference)) continue
        const decoded = decodeURIComponent(reference.split('#')[0])
        if (decoded) queue.push(resolve(dirname(path), decoded))
      }
    }
  }
  return { captured: { ...skill, files, digest: digest(JSON.stringify(files)) }, declaration }
}

export class SkillMethods {
  async inspect(
    skill: InstalledSkill,
    catalog: InstalledSkill[]
  ): Promise<{ slots: SkillSlot[]; errors: string[] }> {
    try {
      const { selected, slots } = await this.collect(skill, catalog)
      return { slots, errors: selected.length ? [] : ['Skill has no method content.'] }
    } catch (error) {
      return {
        slots: [],
        errors: [
          (isNativeError(error) ? error.message : 'Skill package is unavailable.').slice(0, 1000)
        ]
      }
    }
  }

  private async collect(
    skill: InstalledSkill,
    catalog: InstalledSkill[]
  ): Promise<{ selected: CapturedSkill[]; slots: SkillSlot[] }> {
    const selected: CapturedSkill[] = []
    const visited = new Set<string>()
    let slots: SkillSlot[] = []
    const visit = async (current: InstalledSkill): Promise<void> => {
      if (visited.has(current.id)) return
      if (visited.size === 32) throw new Error('Method exceeds its helper limit (32).')
      visited.add(current.id)
      let packageContent: Awaited<ReturnType<typeof capture>>
      try {
        packageContent = await capture(current)
      } catch (error) {
        throw new Error(
          `Skill ${current.name} package is unavailable: ${isNativeError(error) ? error.message : 'could not capture content'}`
        )
      }
      const { captured, declaration } = packageContent
      selected.push(captured)
      const contract = declaration ?? curated[current.name]
      if (current.id === skill.id)
        slots =
          declaration?.slots ??
          prescribedSteps.filter(({ skill: name }) => name === current.name).map(({ slot }) => slot)
      if (contract?.tools.length)
        throw new Error(
          `Skill ${current.name} requires unsupported runtime tools: ${contract.tools.join(', ')}.`
        )
      for (const helper of contract?.helpers ?? []) {
        const candidates = catalog.filter(({ name }) => name === helper)
        const scoped = candidates.filter(({ scope }) => scope === current.scope)
        const matching = scoped.length ? scoped : candidates
        if (matching.length !== 1)
          throw new Error(
            `Skill ${current.name} requires ${helper}: ${matching.length ? 'ambiguous helper' : 'missing helper'}.`
          )
        await visit(matching[0])
      }
    }
    await visit(skill)
    if (
      selected.reduce(
        (bytes, item) =>
          bytes + item.files.reduce((sum, file) => sum + Buffer.byteLength(file.content), 0),
        0
      ) > 1_048_576
    )
      throw new Error('Method exceeds its total content limit (1 MiB).')
    return { selected, slots }
  }

  async pin(
    skills: InstalledSkill[],
    catalog: InstalledSkill[],
    slot: SkillSlot | null,
    presetRevision: number | null
  ): Promise<SkillMethod> {
    const selected: CapturedSkill[] = []
    for (const skill of skills) {
      const captured = await this.collect(skill, catalog)
      if (slot && !captured.slots.includes(slot))
        throw new Error(`Skill ${skill.name} has no declared ${slot} contract.`)
      selected.push(
        ...captured.selected.filter(({ id }) => !selected.some((item) => item.id === id))
      )
    }
    if (
      selected.length > 32 ||
      selected.reduce(
        (bytes, item) =>
          bytes + item.files.reduce((sum, file) => sum + Buffer.byteLength(file.content), 0),
        0
      ) > 1_048_576
    )
      throw new Error('Method exceeds its total capture limit (32 skills / 1 MiB).')
    return {
      slot,
      presetRevision,
      selected,
      inputs: [...new Set(skills.map(({ id }) => id))],
      dispatched: []
    }
  }

  async validate(method: SkillMethod, catalog: InstalledSkill[]): Promise<void> {
    for (const pinned of method.selected) {
      const current = catalog.find(({ id }) => id === pinned.id)
      if (!current || (method.inputs.includes(pinned.id) && current.userInvocable === false))
        throw new Error(
          `Selected skill ${pinned.name} is missing. Review the method and start a new attempt.`
        )
      try {
        const { captured } = await capture(current)
        if (captured.digest === pinned.digest) continue
      } catch {
        throw new Error(
          `Selected skill ${pinned.name} is unavailable. Review the method and start a new attempt.`
        )
      }
      throw new Error(
        `Selected skill ${pinned.name} changed. Review the method and start a new attempt.`
      )
    }
  }
}
