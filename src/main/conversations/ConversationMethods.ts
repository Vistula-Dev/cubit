import { resolve } from 'node:path'
import type { Conversation } from '../../shared/conversations.ts'
import { discussionProjectId } from '../../shared/ideas/discussionContext.ts'
import type { Project, WorkItemData } from '../../shared/projects.ts'
import { getCurrentAcceptedPlan } from '../../shared/workItems/planning.ts'
import {
  emptySkillMethod,
  type InstalledSkill,
  type SkillMethod,
  type SkillSlot
} from '../../shared/skillMethods.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import type { SavedState } from '../persistence/SavedState.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import type { ConversationDirectories } from './ConversationDirectories.ts'
import { pathInCheckout, relocateMethod } from './skills/relocateMethod.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'
import type { SkillCatalog } from './skills/SkillCatalog.ts'
import { SkillMethodError } from './skills/SkillMethodError.ts'
import { SkillMethods } from './skills/SkillMethods.ts'

/** Gives the installed skills, which every step of one dispatch may share. */
type ReadSkills = () => Promise<InstalledSkill[]>

interface MethodRequest {
  cwd: string
  /** The Stage whose preset method applies, or null for skills chosen by the user alone. */
  slot: SkillSlot | null
  /** Skills that the user mentioned in the prompt. */
  direct?: InstalledSkill[]
  /** A method accepted earlier, which replaces the preset. */
  pinned?: SkillMethod
  target?: Conversation['target']
  /** Shares the skills with the other steps of the dispatch. Without it they are read again. */
  readSkills?: ReadSkills
}

/** Selects, pins and checks the skills with which a Conversation works. */
export class ConversationMethods {
  readonly skillMethods: SkillMethods
  /** Conversations whose last request failed because of their method. */
  private readonly blocked = new Set<string>()
  private readonly catalog: SkillCatalog
  private readonly store: SavedState
  private readonly directories: ConversationDirectories
  private readonly workItemDirectory: ConversationDependencies['workItemDirectory']

  constructor(
    captures: ConversationDependencies['persistence']['captures'],
    catalog: SkillCatalog,
    store: SavedState,
    directories: ConversationDirectories,
    workItemDirectory: ConversationDependencies['workItemDirectory']
  ) {
    this.catalog = catalog
    this.store = store
    this.directories = directories
    this.workItemDirectory = workItemDirectory
    this.skillMethods = new SkillMethods(captures, (skills) => catalog.toolsFor(skills))
  }

  block(conversationId: string): void {
    this.blocked.add(conversationId)
  }

  unblock(conversationId: string): void {
    this.blocked.delete(conversationId)
  }

  /** Reads the installed skills when they are first needed, and once for all steps of a dispatch. */
  skillsReader(
    session: RuntimeConversation,
    cwd: string,
    target = session.projection().target
  ): ReadSkills {
    let skills: Promise<InstalledSkill[]> | undefined
    return () => (skills ??= this.reload(session.id, target, cwd))
  }

  /** The skills written as `$name` or `$name@id` in a prompt. */
  async mentioned(prompt: string, readSkills: ReadSkills): Promise<InstalledSkill[]> {
    const mentions = [...prompt.matchAll(/(?:^|\s)\$([\w:-]+)(?:@([a-f0-9]{64}))?(?=\s|$)/g)]
    if (!mentions.length) return []
    const catalog = await readSkills()
    return mentions.map(([, name, id]) => {
      const matching = catalog.filter(
        (skill) => skill.userInvocable !== false && skill.name === name && (!id || skill.id === id)
      )
      if (matching.length !== 1)
        throw new SkillMethodError(
          `Skill ${name} is ${matching.length ? 'ambiguous; select its source in the skill menu' : 'missing'}.`
        )
      return matching[0]
    })
  }

  async prepare(
    session: RuntimeConversation,
    request: MethodRequest
  ): Promise<SkillMethod | undefined> {
    try {
      return request.pinned
        ? await this.usePinned(session, request, request.pinned)
        : await this.usePreset(session, request)
    } catch (error) {
      throw new SkillMethodError(userMessage(error, 'The method could not be prepared.'))
    }
  }

  /**
   * The Turn options that dispatch a method and check it again just before the Turn starts. The
   * content of its packages is always read again, whoever read the list of skills.
   */
  turnOptions(
    session: RuntimeConversation,
    method: SkillMethod | undefined,
    readSkills: ReadSkills
  ): { method?: SkillMethod; validateMethod?: () => Promise<void> } {
    if (!method?.selected.length) return { method }
    return {
      method,
      validateMethod: async () => {
        try {
          await this.skillMethods.validate(method, await readSkills())
        } catch (error) {
          this.block(session.id)
          throw error
        }
      }
    }
  }

  async validate(
    scopeId: string,
    method: SkillMethod,
    target: Conversation['target'],
    cwd: string
  ): Promise<void> {
    await this.skillMethods.validate(method, await this.reload(scopeId, target, cwd))
  }

  async restartAvailable(
    conversation: Conversation,
    item: WorkItemData | undefined,
    project: Project | undefined
  ): Promise<boolean> {
    if (!item || !canRestartMethod(conversation, item)) return false
    const planning = conversation.purpose === 'planning'
    if (this.blocked.has(conversation.id)) return true
    if (planning) {
      const latest = item.timeline.findLast(
        ({ type }) => type === 'planning_requested' || type === 'planning_failed'
      )
      if (latest?.type === 'planning_failed' && latest.payload.methodError) return true
    }
    const pinned =
      conversation.turns.findLast((turn) => turn.method)?.method ??
      item.executionInput?.methods[planning ? 'planning' : 'implementation']
    if (!pinned) return false
    if (
      pinned.slot === conversation.purpose &&
      (project?.skillPreset?.revision ?? null) !== pinned.presetRevision
    )
      return true
    if (!pinned.selected.length) return false
    try {
      const cwd = planning
        ? await this.directories.forConversation(conversation)
        : await this.workItemDirectory(item.id)
      return await this.skillMethods.hasChanged(
        await relocateMethod(this.skillMethods.captures, pinned, project?.repositoryLocation, cwd)
      )
    } catch {
      // A package that cannot be read counts as changed.
      return true
    }
  }

  private reload(
    scopeId: string,
    target: Conversation['target'],
    directory: string
  ): Promise<InstalledSkill[]> {
    return this.catalog.load(scopeId, target, { reload: true, directory })
  }

  private async usePinned(
    session: RuntimeConversation,
    {
      cwd,
      direct = [],
      target,
      readSkills = this.skillsReader(session, cwd, target)
    }: MethodRequest,
    pinned: SkillMethod
  ): Promise<SkillMethod> {
    if (!pinned.selected.length && !direct.length) return { ...pinned, dispatched: [] }
    const catalog = await readSkills()
    const repository = (await this.store.state()).projects.find(
      ({ id }) => id === session.projectId
    )?.repositoryLocation
    const selected = (
      await relocateMethod(this.skillMethods.captures, pinned, repository, cwd)
    ).selected.map((skill, index) => {
      if (skill.path === pinned.selected[index].path) return skill
      const current = catalog.find(
        ({ scope, name, path }) =>
          scope === skill.scope && name === skill.name && resolve(path) === skill.path
      )
      if (!current)
        throw new UserFacingError(
          `Selected skill ${skill.name} is missing in the Work Item Workspace.`
        )
      return { ...skill, id: current.id, path: current.path }
    })
    const method = {
      ...pinned,
      selected,
      inputs: pinned.inputs.map(
        (id) => selected[pinned.selected.findIndex((skill) => skill.id === id)].id
      ),
      dispatched: []
    }
    await this.skillMethods.validate(method, catalog)
    if (direct.some(({ id }) => !selected.some((skill) => skill.id === id)))
      throw new UserFacingError(
        'This attempt pins a different method. Review and start a new attempt to change skills.'
      )
    return method
  }

  private async usePreset(
    session: RuntimeConversation,
    {
      cwd,
      slot,
      direct = [],
      target,
      readSkills = this.skillsReader(session, cwd, target)
    }: MethodRequest
  ): Promise<SkillMethod | undefined> {
    if (!direct.length && !slot) return undefined
    const state = await this.store.state()
    const idea = state.ideas.find(({ conversationIds }) => conversationIds.includes(session.id))
    const projectId = session.projectId ?? (idea && discussionProjectId(idea, session.projection()))
    const project = state.projects.find(({ id }) => id === projectId)
    const preset = project?.skillPreset
    if (!direct.length && !preset) return emptySkillMethod(slot)
    const catalog = await readSkills()
    const skills =
      slot && project && preset
        ? [presetSkill(slot, preset.selections[slot], catalog, project.repositoryLocation, cwd)]
        : []
    return this.skillMethods.pin([...skills, ...direct], catalog, slot, preset?.revision ?? null)
  }
}

/** Whether the Stage of the Work Item still allows the method of this Conversation to restart. */
export function canRestartMethod(conversation: Conversation, item: WorkItemData): boolean {
  const stage = getWorkItemLifecycle(item.timeline, item.implementationRuns)
  if (conversation.purpose === 'planning')
    return stage === 'planning' && item.timeline.some(({ type }) => type === 'planning_requested')
  const run = conversation.implementationRun
  return (
    conversation.purpose === 'implementation' &&
    stage === 'implementing' &&
    !!run &&
    run.status !== 'completed' &&
    !!getCurrentAcceptedPlan(item)
  )
}

/** Finds the skill selected in the preset, which may live in another checkout of the repository. */
function presetSkill(
  slot: SkillSlot,
  selection: InstalledSkill | undefined,
  catalog: InstalledSkill[],
  repository: string,
  cwd: string
): InstalledSkill {
  if (!selection)
    throw new UserFacingError(`Select an available ${slot} method in the Project preset.`)
  const path = pathInCheckout(repository, selection.path, cwd)
  const skill = catalog.find(
    (candidate) =>
      candidate.id === selection.id ||
      (path !== null &&
        candidate.scope === selection.scope &&
        candidate.name === selection.name &&
        resolve(candidate.path) === path)
  )
  if (!skill || skill.userInvocable === false)
    throw new UserFacingError(
      `Selected skill ${selection.name} is missing. Review the Project preset.`
    )
  return skill
}
