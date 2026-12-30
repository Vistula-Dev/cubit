import type { Conversation, ConversationSkill } from '../../../shared/conversations.ts'
import type { InstalledSkill } from '../../../shared/skillMethods.ts'
import type { ConversationDependencies } from '../ConversationDependencies.ts'
import type { ConversationDirectories } from '../ConversationDirectories.ts'
import { mapConcurrently } from '../../mapConcurrently.ts'
import type { RuntimeConnection } from '../../providers/RuntimeConnection.ts'
import { skillIdentity } from './SkillMethods.ts'

type Runtime = RuntimeConnection['process']

const concurrentReads = 4

interface CatalogEntry {
  scopeId: string
  directory: string
  skills: InstalledSkill[]
  target: Conversation['target']
}

/** The installed skills of each scope, which is a Project or a Conversation. */
export class SkillCatalog {
  private readonly entries = new Map<string, CatalogEntry>()
  private readonly tools = new WeakMap<InstalledSkill[], string[]>()
  private readonly watched = new WeakSet<Runtime>()
  /** Whether skills changed since the last reload of every entry began. */
  private outdated = false
  private changeVersion = 0
  private reloading = false
  private readonly dependencies: ConversationDependencies
  private readonly directories: ConversationDirectories
  /** Runs when the skills that a scope can use have changed. */
  private readonly changed: (scopeId: string) => Promise<void>

  constructor(
    dependencies: ConversationDependencies,
    directories: ConversationDirectories,
    changed: (scopeId: string) => Promise<void>
  ) {
    this.dependencies = dependencies
    this.directories = directories
    this.changed = changed
  }

  /** The tools offered by the runtime from which this catalog was read. */
  toolsFor(catalog: InstalledSkill[]): string[] {
    return this.tools.get(catalog) ?? []
  }

  async load(
    scopeId: string,
    target: Conversation['target'] = this.dependencies.defaultTarget(),
    options: { reload?: boolean; directory?: string } = {}
  ): Promise<InstalledSkill[]> {
    const directory = options.directory ?? (await this.directories.forScope(scopeId))
    const key = JSON.stringify([
      scopeId,
      target?.providerId,
      target?.modelId,
      target?.effort,
      directory
    ])
    const known = this.entries.get(key)
    if (known && !options.reload) return known.skills
    const version = this.changeVersion
    const skills = await this.read(target, directory, options.reload ?? false)
    const entry = { scopeId, directory, skills, target }
    this.entries.set(key, entry)
    // An invalidation during the read could only refresh previously registered entries.
    if (version !== this.changeVersion)
      void this.reloadShared([[key, entry]]).catch(() => undefined)
    return skills
  }

  /** Reads the skills of a scope again after its directory changed. */
  refresh(scopeId: string): void {
    for (const [key, entry] of this.entries)
      if (entry.scopeId === scopeId) {
        this.entries.delete(key)
        void this.reload(entry).catch(() => undefined)
      }
  }

  forget(scopeId: string): void {
    for (const [key, entry] of this.entries) if (entry.scopeId === scopeId) this.entries.delete(key)
  }

  private watch(process: Runtime): void {
    if (this.watched.has(process)) return
    this.watched.add(process)
    process.onMessage((message) => {
      if (
        typeof message !== 'object' ||
        message === null ||
        !('method' in message) ||
        message.method !== 'skills/changed'
      )
        return false
      this.changeVersion++
      void this.reloadAll()
      return true
    })
  }

  /** Reads every entry again. Changes that arrive meanwhile are read by one more round. */
  private async reloadAll(): Promise<void> {
    this.outdated = true
    if (this.reloading) return
    this.reloading = true
    while (this.outdated) {
      this.outdated = false
      const shared = Map.groupBy(this.entries, ([, { directory, target }]) =>
        JSON.stringify([directory, target])
      )
      await mapConcurrently([...shared.values()], concurrentReads, (entries) =>
        this.reloadShared(entries).catch(() => undefined)
      )
    }
    this.reloading = false
  }

  /** Reads the skills once for all scopes that use them from the same directory and target. */
  private async reloadShared(entries: [key: string, entry: CatalogEntry][]): Promise<void> {
    const { directory, target } = entries[0][1]
    const skills = await this.read(target, directory, true)
    for (const [key, entry] of entries) {
      if (this.entries.get(key) !== entry) continue
      this.entries.set(key, { ...entry, skills })
      this.announce(entry, skills)
      await this.changed(entry.scopeId).catch(() => undefined)
    }
  }

  private async reload({ scopeId, target }: CatalogEntry): Promise<void> {
    this.announce({ scopeId, target }, await this.load(scopeId, target, { reload: true }))
  }

  private announce(
    { scopeId, target }: Pick<CatalogEntry, 'scopeId' | 'target'>,
    skills: InstalledSkill[]
  ): void {
    this.dependencies.emitSkills({ scopeId, skills: publicSkills(skills), target })
  }

  private async read(
    target: Conversation['target'],
    directory: string,
    reload: boolean
  ): Promise<InstalledSkill[]> {
    const { process } = await this.dependencies.connect(target, new AbortController().signal)
    this.watch(process)
    const skills = (await process.listSkills(directory, reload))
      .filter(({ enabled }) => enabled)
      .map(({ name, description, path, scope = 'unknown', userInvocable }) => ({
        name,
        description,
        path,
        scope,
        id: skillIdentity(scope, path),
        ...(userInvocable === undefined ? {} : { userInvocable })
      }))
    this.tools.set(skills, (await process.supportsDelegation()) ? ['delegation'] : [])
    return skills
  }
}

/** The skills a user can invoke. */
export function publicSkills(skills: InstalledSkill[]): ConversationSkill[] {
  return skills.filter(({ userInvocable }) => userInvocable !== false)
}
