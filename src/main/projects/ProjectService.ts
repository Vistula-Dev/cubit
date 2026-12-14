import { discoverProjectStandards, resolveStandardFile } from './projectStandards.ts'
import { execFile } from 'node:child_process'
import { access, mkdir, realpath, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import {
  projectSchema,
  projectReplySchema,
  projectRequestSchema,
  type WorkItemData,
  type ProjectData,
  type ProjectReply,
  type ProjectRequest
} from '../../shared/projects.ts'
import { getWorkItemLifecycle, type WorkItemLifecycle } from '../../shared/workItemLifecycle.ts'
import {
  createWorkItemTimelineEntry,
  getCurrentDifficultyEstimate,
  getCurrentImplementationPlanCorrection,
  type WorkItemTimelineEntryInput
} from '../../shared/workItemTimeline.ts'
import {
  type AgentRunSnapshot,
  difficultyEstimateRunEntries,
  implementationPlanRunEntries
} from '../../shared/agentRuns.ts'
import type { DifficultyEstimate } from '../../shared/difficultyEstimate.ts'
import type { ImplementationPlan } from '../../shared/implementationPlan.ts'
import {
  isConversationTurnActive,
  type ConversationModelTarget
} from '../../shared/conversations.ts'
import { isPlanningEstimatePending } from '../../shared/planning.ts'
import {
  assertCodeDependencyBase,
  type CodeDependencyEvidenceProvider
} from './codeDependencyReadiness.ts'
import {
  PersistenceService,
  type PersistedAppState,
  type PersistenceResult
} from '../persistence/PersistenceService.ts'

const executeFile = promisify(execFile)

type RepositoryResult = { ok: true; path: string } | { ok: false; error: string }

export class ProjectService {
  private readonly persistence: PersistenceService
  private conversationActivity: (projectId: string) => Promise<boolean> | boolean = () => false
  private projectDeleted: (projectId: string) => void = () => {}
  private workItemDeleted: (workItemId: string) => void = () => {}
  private workspaceCreated: (workItemId: string) => void = () => {}
  beforeWorkItemExecution: (workItemId: string) => Promise<void> = async () => {}
  codeDependencyEvidence: CodeDependencyEvidenceProvider = async () => {
    throw new Error('Prerequisite delivery is unavailable. Connect GitHub and retry.')
  }

  constructor(persistence: PersistenceService) {
    this.persistence = persistence
  }

  setConversationActivity(callback: (projectId: string) => Promise<boolean> | boolean): void {
    this.conversationActivity = callback
  }

  setProjectDeleted(callback: (projectId: string) => void): void {
    this.projectDeleted = callback
  }

  setWorkItemDeleted(callback: (workItemId: string) => void): void {
    this.workItemDeleted = callback
  }

  setWorkspaceCreated(callback: (workItemId: string) => void): void {
    this.workspaceCreated = callback
  }

  async request(input: unknown): Promise<ProjectReply> {
    const request = projectRequestSchema.safeParse(input)
    if (!request.success)
      return projectReplySchema.parse({ ok: false, error: 'Invalid Project request.' })

    try {
      const command = request.data
      if (command.action === 'state') return this.stateReply()
      if (command.action === 'create') {
        const repository = command.newRepositoryName
          ? await initializeRepository(command.repositoryLocation, command.newRepositoryName)
          : await resolveRepository(command.repositoryLocation)
        if (!repository.ok) return projectReplySchema.parse(repository)
        const project: ProjectData = {
          id: randomUUID(),
          name: command.name,
          description: command.description,
          color: command.color,
          repositoryLocation: repository.path,
          checks: [],
          standardsFiles: await discoverProjectStandards(repository.path),
          commitInstructions: ''
        }
        const saved = await this.persistence.update((state) => ({
          ok: true,
          value: { ...state, projects: [...state.projects, project] }
        }))
        return saved.ok
          ? this.stateReply(project.id)
          : this.failure(
              command.newRepositoryName
                ? 'The repository was created, but the Project could not be saved. Use its folder as an existing repository to retry.'
                : saved.error.message
            )
      }

      if (command.action === 'delete' && (await this.conversationActivity(command.projectId)))
        return this.failure('The Project cannot be deleted during an active Conversation Turn.')

      if (command.action === 'edit' && command.standardsFiles) {
        const loaded = await this.persistence.load()
        if (!loaded.ok) return this.failure(loaded.error.message)
        const project = loaded.value.projects.find(({ id }) => id === command.projectId)
        if (!project) return this.failure('Project was not found.')
        await Promise.all(
          command.standardsFiles.map((path) =>
            resolveStandardFile(project.repositoryLocation, path)
          )
        )
      }
      const saved = await this.persistence.update((state) => this.apply(command, state))
      if (saved.ok && command.action === 'delete') this.projectDeleted(command.projectId)
      if (saved.ok && command.action === 'deleteWorkItem') this.workItemDeleted(command.workItemId)
      return saved.ok
        ? this.stateReply(command.action === 'edit' ? command.projectId : undefined)
        : this.failure(saved.error.message)
    } catch {
      return this.failure('Project operation failed.')
    }
  }

  async executionDirectory(projectId: string): Promise<string> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const project = state.value.projects.find(({ id }) => id === projectId)
    if (!project) throw new Error('Project was not found.')
    const repository = await resolveRepository(project.repositoryLocation)
    if (!repository.ok) throw new Error(repository.error)
    return repository.path
  }

  async workItemExecutionDirectory(workItemId: string): Promise<string> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const workItem = state.value.workItems.find(({ id }) => id === workItemId)
    if (!workItem?.workspace) throw new Error('Create a Work Item Workspace before execution.')
    const path = this.persistence.workspaceDirectory(
      workItemId,
      workItem.workspace.branch.split('/').at(-1)!
    )
    const repository = await resolveRepository(path)
    if (!repository.ok || repository.path !== (await realpath(path)))
      throw new Error('Work Item Workspace is unavailable.')
    const main = await this.executionDirectory(workItem.projectId)
    try {
      const [worktreeGit, mainGit, branch] = await Promise.all([
        executeFile('git', ['rev-parse', '--git-common-dir'], { cwd: path, windowsHide: true }),
        executeFile('git', ['rev-parse', '--git-common-dir'], { cwd: main, windowsHide: true }),
        executeFile('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: path, windowsHide: true })
      ])
      if (
        !branch.stdout.trim() ||
        (await realpath(resolve(path, worktreeGit.stdout.trim()))) !==
          (await realpath(resolve(main, mainGit.stdout.trim())))
      )
        throw new Error('Wrong Work Item Workspace.')
      if (
        branch.stdout.trim() !== workItem.workspace.branch &&
        !workItem.workspace.approvedBranches?.includes(branch.stdout.trim())
      )
        await executeFile(
          'git',
          ['merge-base', '--is-ancestor', workItem.workspace.baseCommit, 'HEAD'],
          { cwd: path, windowsHide: true }
        )
    } catch {
      throw new Error('Work Item Workspace no longer matches its recorded branch and base.')
    }
    await this.assertCodeDependencies(
      workItem,
      state.value,
      path,
      workItem.workspace.baseCommit,
      false
    )
    return repository.path
  }

  private async assertCodeDependencies(
    workItem: WorkItemData,
    state: PersistedAppState,
    cwd: string,
    baseCommit: string,
    requireCurrentTarget: boolean
  ): Promise<void> {
    const blockers = workItem.executionInput?.blockerWorkItemIds ?? []
    if (!blockers.length) return
    try {
      await executeFile('git', ['merge-base', '--is-ancestor', baseCommit, 'HEAD'], {
        cwd,
        windowsHide: true
      })
    } catch {
      throw new Error('The Work Item Workspace no longer contains its recorded base commit.')
    }
    if (
      blockers.some(
        (id) =>
          id === workItem.id ||
          !state.workItems.some((item) => item.id === id && item.projectId === workItem.projectId)
      )
    )
      throw new Error(
        'A code prerequisite is missing or belongs to another Project. Review the breakdown.'
      )
    const unresolved: string[] = []
    for (const id of blockers) {
      const blocker = state.workItems.find((item) => item.id === id)!
      if (getWorkItemLifecycle(blocker.timeline, blocker.implementationRuns) !== 'completed')
        throw new Error('A code prerequisite is not completed. Complete it before implementation.')
      const completion = blocker.timeline.findLastIndex((entry) => entry.type === 'task_completed')
      const recorded = blocker.timeline
        .slice(0, completion < 0 ? 0 : completion)
        .findLast(
          (entry) => entry.type === 'review_prepared' || entry.type === 'implementation_accepted'
        )
      const commit =
        recorded?.type === 'review_prepared' || recorded?.type === 'implementation_accepted'
          ? recorded.payload?.commit
          : undefined
      if (!commit) {
        unresolved.push(id)
        continue
      }
      try {
        await executeFile('git', ['merge-base', '--is-ancestor', commit, baseCommit], {
          cwd,
          windowsHide: true
        })
      } catch {
        unresolved.push(id)
      }
    }
    if (unresolved.length) {
      let evidence
      try {
        evidence = await this.codeDependencyEvidence(workItem.projectId, unresolved)
      } catch (error) {
        throw new Error(
          `The committed base does not contain a prerequisite's recorded commit. Update the Project repository or verify its merged pull request. ${error instanceof Error ? error.message : ''}`.trim()
        )
      }
      await assertCodeDependencyBase(cwd, baseCommit, unresolved, evidence, requireCurrentTarget)
    }
  }

  async prepareWorkItemExecutionDirectory(workItemId: string): Promise<string> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const workItem = state.value.workItems.find(({ id }) => id === workItemId)
    if (!workItem) throw new Error('Work Item was not found.')
    const cwd = await this.executionDirectory(workItem.projectId)
    const { stdout: status } = await executeFile(
      'git',
      ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
      { cwd, windowsHide: true }
    )
    if (workItem.workspace) return this.workItemExecutionDirectory(workItemId)
    if (status)
      throw new Error(
        'The Project repository has uncommitted changes. Commit or discard them before starting an Implementation Run.'
      )

    const { stdout } = await executeFile('git', ['rev-parse', '--verify', 'HEAD^{commit}'], {
      cwd,
      windowsHide: true
    })
    const baseCommit = stdout.trim()
    await this.assertCodeDependencies(workItem, state.value, cwd, baseCommit, true)
    const sourceRef = (
      await executeFile('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, windowsHide: true })
    ).stdout.trim()
    const sourceBranch = sourceRef === 'HEAD' ? undefined : sourceRef
    const slug =
      workItem.name
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48)
        .replace(/-$/g, '') || 'implementation'
    const branches = (
      await executeFile('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/cubit/'], {
        cwd,
        windowsHide: true
      })
    ).stdout.split(/\r?\n/)
    let branch = `cubit/${slug}`
    for (let suffix = 2; branches.includes(branch); suffix++) branch = `cubit/${slug}-${suffix}`
    const path = this.persistence.workspaceDirectory(workItemId, branch.slice('cubit/'.length))
    await mkdir(dirname(path), { recursive: true })
    await executeFile('git', ['worktree', 'add', '-b', branch, path, baseCommit], {
      cwd,
      windowsHide: true
    })
    const saved = await this.persistence.update((current) => {
      if (!current.workItems.some(({ id }) => id === workItemId))
        return {
          ok: false,
          error: { code: 'invalid', message: 'Work Item was removed during Workspace creation.' }
        }
      return {
        ok: true,
        value: {
          ...current,
          workItems: current.workItems.map((item) =>
            item.id === workItemId
              ? {
                  ...item,
                  workspace: { baseCommit, sourceBranch, branch },
                  timeline: [
                    ...item.timeline,
                    createWorkItemTimelineEntry({
                      type: 'git_worktree_created',
                      description: 'Git Worktree created.',
                      payload: { repositoryPath: path, branch, baseCommit }
                    })
                  ]
                }
              : item
          )
        }
      }
    })
    if (!saved.ok)
      throw new Error(`Workspace was created but could not be recorded: ${saved.error.message}`)
    this.workspaceCreated(workItemId)
    return this.workItemExecutionDirectory(workItemId)
  }

  async supportingDirectory(
    projectId: string,
    workItemId: string | null
  ): Promise<{ path: string; baseCommit?: string }> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const workItem = state.value.workItems.find(
      (item) => item.id === workItemId && item.projectId === projectId
    )
    if (workItemId && !workItem) throw new Error('Work Item was not found in this Project.')
    return workItem?.workspace
      ? {
          path: await this.workItemExecutionDirectory(workItem.id),
          baseCommit: workItem.workspace.baseCommit
        }
      : { path: await this.executionDirectory(projectId) }
  }

  async difficultyEstimateContext(workItemId: string): Promise<{
    cwd: string
    workItemName: string
    workItemDescription: string
  }> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const workItem = state.value.workItems.find(({ id }) => id === workItemId)
    if (!workItem?.assistanceMode) throw new Error('Assisted Work Item was not found.')
    return {
      cwd: await this.executionDirectory(workItem.projectId),
      workItemName: workItem.name,
      workItemDescription: workItem.description
    }
  }

  async implementationPlanContext(workItemId: string): Promise<{
    cwd: string
    workItemName: string
    workItemDescription: string
    difficultyEstimate: DifficultyEstimate
    previousPlan?: ImplementationPlan
    rejectionComment?: string
  }> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const workItem = state.value.workItems.find(({ id }) => id === workItemId)
    if (!workItem?.assistanceMode) throw new Error('Assisted Work Item was not found.')
    const difficultyEstimate = getCurrentDifficultyEstimate(workItem.timeline)
    if (!difficultyEstimate) throw new Error('A valid Difficulty Estimate is required.')
    const correction = getCurrentImplementationPlanCorrection(workItem.timeline)
    return {
      cwd: await this.executionDirectory(workItem.projectId),
      workItemName: workItem.name,
      workItemDescription: workItem.description,
      difficultyEstimate,
      ...(correction ?? {})
    }
  }

  async recordAgentRun(
    snapshot: AgentRunSnapshot,
    implementationPlanTarget?: ConversationModelTarget
  ): Promise<void> {
    const saved = await this.persistence.update((state) => {
      const workItem = state.workItems.find(({ id }) => id === snapshot.workItemId)
      if (!workItem?.assistanceMode) return { ok: true, value: state }
      const entries = (
        snapshot.kind === 'difficulty_estimate'
          ? difficultyEstimateRunEntries(workItem, snapshot)
          : implementationPlanRunEntries(workItem, snapshot, implementationPlanTarget)
      ).map((entry) => createWorkItemTimelineEntry(entry))
      if (!entries.length) return { ok: true, value: state }
      return {
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) =>
            item.id === workItem.id ? { ...item, timeline: [...item.timeline, ...entries] } : item
          )
        }
      }
    })
    if (!saved.ok) throw new Error(saved.error.message)
  }

  private async stateReply(projectId?: string): Promise<ProjectReply> {
    let state = await this.persistence.load()
    if (state.ok) {
      for (const project of state.value.projects.filter(
        ({ standardsFiles }) => standardsFiles === undefined
      )) {
        let standardsFiles: string[]
        try {
          standardsFiles = await discoverProjectStandards(project.repositoryLocation)
        } catch {
          continue
        }
        const saved = await this.persistence.update((current) => ({
          ok: true,
          value: {
            ...current,
            projects: current.projects.map((candidate) =>
              candidate.id === project.id && candidate.standardsFiles === undefined
                ? { ...candidate, standardsFiles }
                : candidate
            )
          }
        }))
        if (!saved.ok) return this.failure(saved.error.message)
      }
      state = await this.persistence.load()
    }
    return state.ok
      ? this.success(
          state.value,
          projectId ? state.value.projects.find(({ id }) => id === projectId) : undefined
        )
      : this.failure(state.error.message)
  }

  private apply(
    command: Exclude<ProjectRequest, { action: 'create' | 'state' }>,
    state: PersistedAppState
  ): PersistenceResult<PersistedAppState> {
    if (command.action === 'edit') {
      if (!state.projects.some(({ id }) => id === command.projectId))
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Project was not found.' }
        }
      return {
        ok: true as const,
        value: {
          ...state,
          projects: state.projects.map((project) =>
            project.id === command.projectId
              ? projectSchema.parse({
                  ...project,
                  name: command.name,
                  description: command.description,
                  color: command.color,
                  checks: command.checks,
                  standardsFiles: command.standardsFiles ?? project.standardsFiles,
                  commitInstructions: command.commitInstructions
                })
              : project
          )
        }
      }
    }
    if (command.action === 'delete') {
      if (state.ideas.some((idea) => idea.projectId === command.projectId))
        return {
          ok: false,
          error: {
            code: 'invalid',
            message:
              'This Project is referenced by an Idea. Retain the Project to preserve discovery evidence.'
          }
        }
      if (!state.projects.some(({ id }) => id === command.projectId))
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Project was not found.' }
        }
      return {
        ok: true as const,
        value: {
          ...state,
          projects: state.projects.filter(({ id }) => id !== command.projectId),
          workItems: state.workItems.filter(({ projectId }) => projectId !== command.projectId),
          conversations: state.conversations.filter(
            ({ projectId }) => projectId !== command.projectId
          )
        }
      }
    }
    if (command.action === 'createWorkItem') {
      const lifecycleState = command.assistanceMode ? 'draft' : command.lifecycleState
      if (!state.projects.some(({ id }) => id === command.projectId))
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Project was not found.' }
        }
      const ordering =
        Math.max(
          -1,
          ...state.workItems
            .filter(
              ({ projectId, timeline }) =>
                projectId === command.projectId && getWorkItemLifecycle(timeline) === lifecycleState
            )
            .map(({ ordering: itemOrdering }) => itemOrdering)
        ) + 1
      const workItem: WorkItemData = {
        id: randomUUID(),
        projectId: command.projectId,
        name: command.name,
        description: command.description,
        assistanceMode: command.assistanceMode,
        ordering,
        timeline: [
          createWorkItemTimelineEntry({
            type: 'work_item_created',
            description: 'Work Item created.'
          }),
          ...(lifecycleState === 'draft'
            ? []
            : [createWorkItemTimelineEntry(moveTimelineEntry(lifecycleState))])
        ],
        promotion: null,
        manualPlanningResult: null,
        workspace: null,
        implementationRuns: [],
        reviewRuns: []
      }
      return { ok: true as const, value: { ...state, workItems: [...state.workItems, workItem] } }
    }
    if (command.action === 'editWorkItem') {
      const workItem = state.workItems.find(({ id }) => id === command.workItemId)
      if (
        (workItem?.clickUpPublication?.state === 'uncertain' ||
          workItem?.githubIssuePublication?.state === 'uncertain') &&
        (workItem.name !== command.name || workItem.description !== command.description)
      )
        return {
          ok: false,
          error: {
            code: 'invalid',
            message: 'Reconcile the uncertain tracker publication before changing this Work Item.'
          }
        }
      if (
        workItem?.externalTask &&
        (workItem.name !== command.name || workItem.description !== command.description)
      )
        return {
          ok: false,
          error: {
            code: 'invalid',
            message: 'Edit shared content through the external task controls.'
          }
        }
      if (!workItem)
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Work Item was not found.' }
        }
      return {
        ok: true as const,
        value: {
          ...state,
          workItems: state.workItems.map((item) =>
            item.id === workItem.id
              ? {
                  ...item,
                  name: command.name,
                  description: command.description,
                  assistanceMode:
                    getWorkItemLifecycle(item.timeline, item.implementationRuns) === 'draft'
                      ? command.assistanceMode
                      : item.assistanceMode
                }
              : item
          )
        }
      }
    }
    if (command.action === 'deleteWorkItem') {
      if (
        state.workItems.some((item) =>
          item.executionInput?.blockerWorkItemIds.includes(command.workItemId)
        )
      )
        return {
          ok: false as const,
          error: {
            code: 'invalid' as const,
            message:
              'This Work Item is a required code prerequisite. Review its dependent work before deleting it.'
          }
        }
      const deleting = state.workItems.find(({ id }) => id === command.workItemId)
      if (!deleting)
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Work Item was not found.' }
        }
      if (
        [...deleting.implementationRuns, ...deleting.reviewRuns].some(
          ({ status }) => status === 'starting' || status === 'active'
        )
      )
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Stop the active Run first.' }
        }
      if (
        isPlanningEstimatePending(deleting) ||
        state.conversations.some(
          (conversation) =>
            conversation.workItemId === deleting.id &&
            isConversationTurnActive(conversation.turns.at(-1))
        )
      )
        return {
          ok: false as const,
          error: {
            code: 'invalid' as const,
            message: 'Stop the active planning conversation first.'
          }
        }
      return {
        ok: true as const,
        value: {
          ...state,
          workItems: state.workItems.filter(({ id }) => id !== command.workItemId),
          conversations: state.conversations.filter(
            ({ workItemId }) => workItemId !== command.workItemId
          )
        }
      }
    }
    if (command.action === 'resetWorkItem') {
      const workItem = state.workItems.find(({ id }) => id === command.workItemId)
      if (!workItem)
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Work Item was not found.' }
        }
      if (getWorkItemLifecycle(workItem.timeline, workItem.implementationRuns) === 'draft')
        return {
          ok: false as const,
          error: { code: 'invalid' as const, message: 'Work Item is already in Draft.' }
        }
      const ordering =
        Math.max(
          -1,
          ...state.workItems
            .filter(
              (item) =>
                item.projectId === workItem.projectId &&
                getWorkItemLifecycle(item.timeline, item.implementationRuns) === 'draft'
            )
            .map((item) => item.ordering)
        ) + 1
      return {
        ok: true as const,
        value: {
          ...state,
          workItems: state.workItems.map((item) =>
            item.id === workItem.id
              ? {
                  ...item,
                  ordering,
                  timeline: [
                    ...item.timeline,
                    createWorkItemTimelineEntry({
                      type: 'moved_to_draft',
                      description: 'Reset to Draft.'
                    })
                  ]
                }
              : item
          )
        }
      }
    }
    if (
      command.action === 'acceptImplementationPlan' ||
      command.action === 'rejectImplementationPlan'
    ) {
      return {
        ok: false as const,
        error: {
          code: 'invalid' as const,
          message: 'Review and accept the proposal in the planning Conversation.'
        }
      }
    }
    const workItem = state.workItems.find(({ id }) => id === command.workItemId)
    if (!workItem)
      return {
        ok: false as const,
        error: { code: 'invalid' as const, message: 'Work Item was not found.' }
      }
    const projectItemIds = new Set(
      state.workItems
        .filter(
          ({ projectId, externalTask }) =>
            projectId === workItem.projectId && !externalTask?.archived
        )
        .map(({ id }) => id)
    )
    const orderedIds = Object.values(command.itemOrder).flat()
    if (
      orderedIds.length !== projectItemIds.size ||
      new Set(orderedIds).size !== orderedIds.length ||
      orderedIds.some((id) => !projectItemIds.has(id))
    )
      return {
        ok: false as const,
        error: { code: 'invalid' as const, message: 'Invalid Work Item ordering.' }
      }
    if (workItem.assistanceMode)
      return {
        ok: false as const,
        error: {
          code: 'invalid' as const,
          message: 'Assisted Work Items cannot be moved manually.'
        }
      }
    const ordering = new Map(
      Object.values(command.itemOrder).flatMap((ids) =>
        ids.map((id, index) => [id, index] as const)
      )
    )
    return {
      ok: true as const,
      value: {
        ...state,
        workItems: state.workItems.map((item) =>
          item.projectId === workItem.projectId
            ? {
                ...item,
                ...(item.id === workItem.id &&
                getWorkItemLifecycle(item.timeline, item.implementationRuns) !==
                  command.lifecycleState
                  ? {
                      timeline: [
                        ...item.timeline,
                        createWorkItemTimelineEntry(moveTimelineEntry(command.lifecycleState))
                      ]
                    }
                  : {}),
                ordering: ordering.get(item.id) ?? item.ordering
              }
            : item
        )
      }
    }
  }

  private success(state: PersistedAppState, project?: ProjectData): ProjectReply {
    return projectReplySchema.parse({
      ok: true,
      ...(project ? { project } : {}),
      projects: state.projects,
      workItems: state.workItems
    })
  }

  private failure(error: string): ProjectReply {
    return projectReplySchema.parse({ ok: false, error })
  }
}

function moveTimelineEntry(lifecycleState: WorkItemLifecycle): WorkItemTimelineEntryInput {
  const entries = {
    draft: { type: 'moved_to_draft', description: 'Moved to Draft.' },
    planning: { type: 'moved_to_planning', description: 'Moved to Planning.' },
    implementing: { type: 'moved_to_implementing', description: 'Moved to Implementing.' },
    review: { type: 'moved_to_review', description: 'Moved to Review.' },
    completed: { type: 'moved_to_complete', description: 'Moved to Complete.' }
  } as const satisfies Record<WorkItemLifecycle, WorkItemTimelineEntryInput>
  return entries[lifecycleState]
}

async function initializeRepository(parent: string, name: string): Promise<RepositoryResult> {
  const location = /^~(?:[/\\]|$)/.test(parent) ? join(homedir(), parent.slice(2)) : parent
  if (!isAbsolute(location))
    return {
      ok: false,
      error: 'Choose an absolute repository parent location or a path starting with ~/.'
    }
  const destination = join(location, name)
  try {
    await mkdir(location, { recursive: true })
    await mkdir(destination)
  } catch (error) {
    return {
      ok: false,
      error:
        isErrorWithCode(error) && error.code === 'EEXIST'
          ? 'The repository destination already exists. Choose a different name or location.'
          : 'The repository folder could not be created. Check the location and its permissions.'
    }
  }
  try {
    await executeFile('git', ['init', '--', destination], { windowsHide: true })
  } catch (error) {
    return {
      ok: false,
      error: `${gitDiagnostic(error) ?? 'Git initialization failed.'} The new folder was kept; remove it or choose another name before retrying.`
    }
  }
  return resolveRepository(destination)
}

async function resolveRepository(location: string): Promise<RepositoryResult> {
  try {
    if (!(await stat(location)).isDirectory())
      return { ok: false, error: 'Repository location is not a directory.' }
  } catch (error) {
    return {
      ok: false,
      error:
        isErrorWithCode(error) && error.code === 'ENOENT'
          ? 'Repository directory does not exist.'
          : 'Repository directory could not be accessed. Check its permissions.'
    }
  }

  let output: string
  try {
    const { stdout } = await executeFile(
      'git',
      ['-C', location, 'rev-parse', '--is-inside-work-tree', '--show-toplevel'],
      { windowsHide: true }
    )
    output = stdout
  } catch (error) {
    const diagnostic = gitDiagnostic(error)
    if (diagnostic) return { ok: false, error: diagnostic }
    return repositoryFailure(location)
  }

  const [insideWorkTree, topLevel] = output.trim().split(/\r?\n/)
  if (insideWorkTree !== 'true' || !topLevel) return repositoryFailure(location)
  try {
    return { ok: true, path: await realpath(topLevel) }
  } catch {
    return {
      ok: false,
      error: 'The repository checkout could not be resolved to a canonical directory.'
    }
  }
}

async function repositoryFailure(location: string): Promise<RepositoryResult> {
  const hasGitMetadata = await access(join(location, '.git')).then(
    () => true,
    () => false
  )
  return {
    ok: false,
    error: hasGitMetadata
      ? 'The selected directory is not a valid Git repository with a working tree.'
      : 'The selected directory is not a Git repository.'
  }
}

function gitDiagnostic(error: unknown): string | null {
  if (isErrorWithCode(error) && error.code === 'ENOENT')
    return 'Git is unavailable. Install Git and ensure it is on PATH.'
  const stderr =
    typeof error === 'object' &&
    error !== null &&
    'stderr' in error &&
    (typeof error.stderr === 'string' || Buffer.isBuffer(error.stderr))
      ? String(error.stderr)
      : ''
  if (/dubious ownership|safe\.directory/i.test(stderr))
    return 'Git blocked this repository as unsafe. Add it to Git safe.directory and try again.'
  if (/permission denied|access is denied/i.test(stderr))
    return 'Git could not access this repository. Check its permissions.'
  return null
}

function isErrorWithCode(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === 'object' && error !== null && 'code' in error
}
