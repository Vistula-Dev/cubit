import type { SkillCaptures } from '../../persistence/SkillCaptures.ts'
import { errorCode } from '../../errorCode.ts'
import { UserFacingError, userMessage } from '../../UserFacingError.ts'
import { createHash } from 'node:crypto'
import { open, realpath } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import {
  presetSteps,
  skillSlotSchema,
  type InstalledSkill,
  type CapturedSkill,
  type SkillFiles,
  type SkillSlot,
  type SkillMethod
} from '../../../shared/skillMethods.ts'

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

const pluginManifestSchema = z.object({
  name: z.literal('superpowers'),
  skills: z.literal('./skills/')
})

const curated: Record<string, { helpers: string[]; tools: string[]; support?: string[] }> = {
  'grill-me': { helpers: ['grilling'], tools: [] },
  grilling: { helpers: [], tools: ['delegation'] },
  'to-spec': { helpers: [], tools: [] },
  'to-tickets': { helpers: [], tools: [] },
  implement: { helpers: ['tdd', 'code-review'], tools: [] },
  tdd: { helpers: [], tools: [] },
  'code-review': { helpers: [], tools: ['delegation'] },
  'superpowers:brainstorming': {
    helpers: [],
    tools: ['delegation'],
    support: ['builder-check-prompt.md', 'visual-companion.md']
  },
  'superpowers:writing-plans': { helpers: [], tools: [] },
  'superpowers:executing-plans': {
    helpers: [
      'superpowers:test-driven-development',
      'superpowers:verification-before-completion',
      'superpowers:requesting-code-review'
    ],
    tools: ['delegation']
  },
  'superpowers:requesting-code-review': { helpers: [], tools: ['delegation'] }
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

async function boundedRead(
  root: string,
  path: string,
  remaining: number,
  pluginManifest = false
): Promise<string> {
  const escapes = 'Skill package reference escapes its package boundary.'
  if (!inside(root, path)) throw new UserFacingError(escapes)
  const canonical = await realpath(path)
  if (!inside(root, canonical)) throw new UserFacingError(escapes)
  if (
    [path, canonical].some(
      (filePath) =>
        relative(root, filePath)
          .split(/[\\/]/)
          .some(
            (part) =>
              (part.startsWith('.') && !(pluginManifest && part === '.codex-plugin')) ||
              /^(credentials|secrets?|tokens?)(?:[.-]|$)/i.test(part)
          ) ||
        !['.md', '.txt', '.json', '.ts', '.js', '.mjs', '.py', '.sh'].includes(
          extname(filePath).toLowerCase()
        )
    )
  )
    throw new UserFacingError('Skill package references unsupported or sensitive content.')
  const file = await open(path, 'r')
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > remaining)
      throw new UserFacingError('Skill package exceeds its content limit (256 KiB).')
    const buffer = Buffer.alloc(remaining + 1)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    if (bytesRead > remaining)
      throw new UserFacingError('Skill package exceeds its content limit (256 KiB).')
    const content = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead))
    if (content.includes('\0')) throw new UserFacingError('Skill package contains binary content.')
    return content
  } finally {
    await file.close()
  }
}

interface SkillPackage extends CapturedSkill {
  files: SkillFiles
}

async function capture(
  skill: InstalledSkill
): Promise<{ captured: SkillPackage; declaration: Declaration | null }> {
  const directory = await realpath(dirname(skill.path))
  let root = directory
  let pluginManifest: SkillFiles[number] | undefined
  // Native plugin catalogs place sibling skills under one declared package.
  if (skill.name.startsWith('superpowers:') && dirname(directory).endsWith(`${sep}skills`)) {
    const packageRoot = dirname(dirname(directory))
    const path = resolve(packageRoot, '.codex-plugin/plugin.json')
    const content = await boundedRead(packageRoot, path, 16_384, true)
    pluginManifestSchema.parse(JSON.parse(content))
    pluginManifest = { path, content }
    root = await realpath(packageRoot)
  }
  const manifest = resolve(directory, 'cubit-skill.json')
  let declaration: Declaration | null = null
  try {
    declaration = declarationSchema.parse(JSON.parse(await boundedRead(root, manifest, 16_384)))
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') throw error
  }
  const queue = [
    // The skill may be reached through a link, so it is read from the resolved package.
    resolve(directory, basename(skill.path)),
    ...(declaration ? [manifest] : []),
    ...(declaration?.support ?? curated[skill.name]?.support ?? []).map((path) =>
      resolve(directory, path)
    )
  ]
  const files: SkillFiles = pluginManifest ? [pluginManifest] : []
  const visited = new Set<string>(files.map(({ path }) => path))
  let remaining =
    262_144 - files.reduce((bytes, { content }) => bytes + Buffer.byteLength(content), 0)
  while (queue.length) {
    const path = queue.shift()!
    if (visited.has(path)) continue
    if (visited.size === 32) throw new UserFacingError('Skill package exceeds its file limit (32).')
    visited.add(path)
    const content = await boundedRead(root, path, remaining).catch((error: unknown) => {
      if (errorCode(error) !== 'ENOENT') throw error
      throw new UserFacingError(`Skill package references a missing file: ${basename(path)}.`, {
        cause: error
      })
    })
    remaining -= Buffer.byteLength(content)
    files.push({ path, content })
    if (extname(path).toLowerCase() === '.md') {
      const prose = content.replace(/^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\s*\1\s*$/gm, '')
      for (const match of prose.matchAll(/\[[^\]]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)) {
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
  readonly captures: SkillCaptures
  private readonly runtimeTools: (catalog: InstalledSkill[]) => string[]

  constructor(
    captures: SkillCaptures,
    runtimeTools: (catalog: InstalledSkill[]) => string[] = () => []
  ) {
    this.runtimeTools = runtimeTools
    this.captures = captures
  }

  async inspect(
    skill: InstalledSkill,
    catalog: InstalledSkill[],
    tools: string[] = this.runtimeTools(catalog)
  ): Promise<{ slots: SkillSlot[]; errors: string[] }> {
    try {
      const { slots } = await this.collect(skill, catalog, tools)
      return { slots, errors: [] }
    } catch (error) {
      return {
        slots: [],
        errors: [userMessage(error, 'Skill package is unavailable.')]
      }
    }
  }

  private async collect(
    skill: InstalledSkill,
    catalog: InstalledSkill[],
    tools: string[]
  ): Promise<{ selected: SkillPackage[]; slots: SkillSlot[] }> {
    const selected: SkillPackage[] = []
    const visited = new Set<string>()
    let slots: SkillSlot[] = []
    const visit = async (current: InstalledSkill): Promise<void> => {
      if (visited.has(current.id)) return
      if (visited.size === 32) throw new UserFacingError('Method exceeds its helper limit (32).')
      visited.add(current.id)
      let packageContent: Awaited<ReturnType<typeof capture>>
      try {
        packageContent = await capture(current)
      } catch (error) {
        throw new UserFacingError(
          `Skill ${current.name} package is unavailable: ${userMessage(error, 'could not capture content')}`,
          { cause: error }
        )
      }
      const { captured, declaration } = packageContent
      selected.push(captured)
      const contract = declaration ?? curated[current.name]
      if (current.id === skill.id)
        slots =
          declaration?.slots ??
          [...presetSteps('Matt'), ...presetSteps('Superpowers')]
            .filter(({ skill: name }) => name === current.name)
            .map(({ slot }) => slot)
      const missing = contract?.tools.filter((tool) => !tools.includes(tool)) ?? []
      if (missing.length)
        throw new UserFacingError(
          `Skill ${current.name} requires unsupported runtime tools: ${missing.join(', ')}. Enable the required capability in the Codex runtime and refresh skills.`
        )
      for (const helper of contract?.helpers ?? []) {
        const candidates = catalog.filter(({ name }) => name === helper)
        const scoped = candidates.filter(({ scope }) => scope === current.scope)
        const matching = scoped.length ? scoped : candidates
        if (matching.length !== 1)
          throw new UserFacingError(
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
      throw new UserFacingError('Method exceeds its total content limit (1 MiB).')
    return { selected, slots }
  }

  async pin(
    skills: InstalledSkill[],
    catalog: InstalledSkill[],
    slot: SkillSlot | null,
    presetRevision: number | null,
    tools: string[] = this.runtimeTools(catalog)
  ): Promise<SkillMethod> {
    const selected: SkillPackage[] = []
    for (const skill of skills) {
      const captured = await this.collect(skill, catalog, tools)
      if (slot && !captured.slots.includes(slot))
        throw new UserFacingError(`Skill ${skill.name} has no declared ${slot} contract.`)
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
      throw new UserFacingError('Method exceeds its total capture limit (32 skills / 1 MiB).')
    return {
      slot,
      presetRevision,
      selected: await Promise.all(
        selected.map(async ({ files, ...skill }) => {
          await this.captures.save(files)
          return skill
        })
      ),
      inputs: [...new Set(skills.map(({ id }) => id))],
      dispatched: []
    }
  }

  async hasChanged(method: SkillMethod): Promise<boolean> {
    for (const pinned of method.selected) {
      try {
        const { captured } = await capture(pinned)
        if (captured.digest !== pinned.digest) return true
      } catch {
        return true
      }
    }
    return false
  }

  /** Checks a pinned method against files on disk without saving captures or starting a runtime. */
  async inspectPinned(
    method: SkillMethod
  ): Promise<{ changed: string[]; unavailable: Array<{ name: string; reason: string }> }> {
    const changed: string[] = []
    const unavailable: Array<{ name: string; reason: string }> = []
    for (const pinned of method.selected) {
      try {
        const { captured } = await capture(pinned)
        if (captured.digest !== pinned.digest) changed.push(pinned.name)
      } catch (error) {
        unavailable.push({
          name: pinned.name,
          reason:
            errorCode(error) === 'ENOENT'
              ? `Selected skill ${pinned.name} is missing.`
              : `Selected skill ${pinned.name} is unavailable: ${userMessage(error, 'could not read skill')}`
        })
      }
    }
    return { changed, unavailable }
  }

  /** Inspects a single selected preset skill on disk without saving captures or starting a runtime. */
  async inspectSelectedSkill(
    skill: InstalledSkill,
    slot: SkillSlot | null
  ): Promise<
    { ok: true; captured: CapturedSkill; helpers: string[] } | { ok: false; reason: string }
  > {
    if (skill.userInvocable === false)
      return { ok: false, reason: `Selected skill ${skill.name} is no longer invocable.` }
    try {
      const { captured, declaration } = await capture(skill)
      const slots =
        declaration?.slots ??
        [...presetSteps('Matt'), ...presetSteps('Superpowers')]
          .filter(({ skill: name }) => name === skill.name)
          .map(({ slot: presetSlot }) => presetSlot)
      if (slot && !slots.includes(slot))
        return { ok: false, reason: `Skill ${skill.name} has no declared ${slot} contract.` }
      const contract = declaration ?? curated[skill.name]
      const summary: CapturedSkill = {
        id: captured.id,
        name: captured.name,
        description: captured.description,
        path: captured.path,
        scope: captured.scope,
        ...(captured.userInvocable === undefined ? {} : { userInvocable: captured.userInvocable }),
        digest: captured.digest
      }
      return { ok: true, captured: summary, helpers: contract?.helpers ?? [] }
    } catch (error) {
      return {
        ok: false,
        reason:
          errorCode(error) === 'ENOENT'
            ? `Selected skill ${skill.name} is missing. Review the Project preset.`
            : `Selected skill ${skill.name} is unavailable: ${userMessage(error, 'could not capture content')}`
      }
    }
  }

  async validate(
    method: SkillMethod,
    catalog: InstalledSkill[],
    tools: string[] = this.runtimeTools(catalog)
  ): Promise<void> {
    for (const id of method.inputs) {
      const current = catalog.find((skill) => skill.id === id)
      if (current) {
        try {
          await this.collect(current, catalog, tools)
        } catch (error) {
          throw new UserFacingError(
            `Pinned method is unavailable: ${userMessage(error, 'could not validate skill')}`,
            { cause: error }
          )
        }
      }
    }
    for (const pinned of method.selected) {
      const current = catalog.find(({ id }) => id === pinned.id)
      if (!current || (method.inputs.includes(pinned.id) && current.userInvocable === false))
        throw new UserFacingError(
          `Selected skill ${pinned.name} is missing. Review the method and start a new attempt.`
        )
      try {
        const { captured } = await capture(current)
        if (captured.digest === pinned.digest) continue
      } catch {
        throw new UserFacingError(
          `Selected skill ${pinned.name} is unavailable. Review the method and start a new attempt.`
        )
      }
      throw new UserFacingError(
        `Selected skill ${pinned.name} changed. Review the method and start a new attempt.`
      )
    }
  }
}
