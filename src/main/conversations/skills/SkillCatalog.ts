import { z } from 'zod'
import type {
  Conversation,
  ConversationSkill,
  ConversationSkillsEvent
} from '../../../shared/conversations.ts'
import type { InstalledSkill } from '../../../shared/skillMethods.ts'
import { skillsListSchema } from '../../providers/runtimeMessages.ts'
import type { ConversationDependencies } from '../ConversationDependencies.ts'
import type { ConversationDirectories } from '../ConversationDirectories.ts'
import type { RuntimeConnection } from '../../providers/RuntimeConnection.ts'
import { detectDelegationSupport } from './detectDelegationSupport.ts'
import { skillIdentity } from './SkillMethods.ts'

type Runtime = RuntimeConnection['process']

interface CatalogEntry {
  scopeId: string
  directory: string
  skills: InstalledSkill[]
  target: Conversation['target']
}

const installedPluginSchema = z.object({
  plugin: z.object({ summary: z.object({ installed: z.boolean(), enabled: z.boolean() }) })
})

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
    this.tools.set(skills, (await detectDelegationSupport(process)) ? ['delegation'] : [])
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
    forceReload: boolean
  ): Promise<InstalledSkill[]> {
    const list = (force: boolean): Promise<z.infer<typeof skillsListSchema>> =>
      process.request('skills/list', { cwds: [directory], forceReload: force }, skillsListSchema)
    let result = await list(forceReload)
    const hydrated = result.data.some(({ skills }) =>
      skills.some(({ name }) => name === 'superpowers:brainstorming')
    )
    if (!hydrated && (await hydratePluginSkills(process)))
      result = await list(true).catch(() => result)
    return (result.data.find(({ cwd }) => cwd === directory)?.skills ?? [])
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

/** Reading the installed plugin hydrates its native catalog on a fresh CLI connection. */
async function hydratePluginSkills(process: Runtime): Promise<boolean> {
  try {
    const { plugin } = await process.request(
      'plugin/read',
      { remoteMarketplaceName: 'openai-curated-remote', pluginName: 'superpowers' },
      installedPluginSchema,
      5000
    )
    return plugin.summary.installed && plugin.summary.enabled
  } catch {
    // The native catalog stays usable when the optional plugin or endpoint is unavailable.
    return false
  }
}

/** The skills a user can invoke. */
export function publicSkills(skills: InstalledSkill[]): ConversationSkill[] {
  return skills.filter(({ userInvocable }) => userInvocable !== false)
}
