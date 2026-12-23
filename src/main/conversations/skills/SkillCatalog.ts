import type {
  Conversation,
  ConversationSkill,
  ConversationSkillsEvent
} from '../../../shared/conversations.ts'
import type { InstalledSkill } from '../../../shared/skillMethods.ts'
import type { ConversationDependencies } from '../ConversationDependencies.ts'
import type { ConversationDirectories } from '../ConversationDirectories.ts'
import type { RuntimeConnection } from '../../providers/RuntimeConnection.ts'
import { skillIdentity } from './SkillMethods.ts'

type Runtime = RuntimeConnection['process']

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
    const { process } = await this.dependencies.connect(target, new AbortController().signal)
    this.watch(process)
    const skills = await this.read(process, directory, options.reload ?? false)
    this.tools.set(skills, (await process.supportsDelegation()) ? ['delegation'] : [])
    this.entries.set(key, { scopeId, directory, skills, target })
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
      for (const entry of this.entries.values())
        void this.reload(entry, entry.directory)
          .then(() => this.changed(entry.scopeId))
          .catch(() => undefined)
      return true
    })
  }

  private async reload({ scopeId, target }: CatalogEntry, directory?: string): Promise<void> {
    const skills = await this.load(scopeId, target, { reload: true, directory })
    const event: ConversationSkillsEvent = { scopeId, skills: publicSkills(skills), target }
    this.dependencies.emitSkills(event)
  }

  private async read(
    process: Runtime,
    directory: string,
    reload: boolean
  ): Promise<InstalledSkill[]> {
    return (await process.listSkills(directory, reload))
      .filter(({ enabled }) => enabled)
      .map(({ name, description, path, scope = 'unknown', userInvocable }) => ({
        name,
        description,
        path,
        scope,
        id: skillIdentity(scope, path),
        ...(userInvocable === undefined ? {} : { userInvocable })
      }))
  }
}

/** The skills a user can invoke. */
export function publicSkills(skills: InstalledSkill[]): ConversationSkill[] {
  return skills.filter(({ userInvocable }) => userInvocable !== false)
}
