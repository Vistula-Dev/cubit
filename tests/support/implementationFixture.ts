import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { ConversationService } from '../../src/main/conversations/ConversationService.ts'
import type { BeforeSave } from '../../src/main/workItems/SavedVersions.ts'
import { PersistenceService } from '../../src/main/persistence/PersistenceService.ts'
import type { PersistedAppState } from '../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../src/main/projects/ProjectService.ts'
import type { CodexProcess } from '../../src/main/providers/codex/CodexProcess.ts'
import type { ConnectRuntime } from '../../src/main/providers/RuntimeConnection.ts'
import { UserFacingError } from '../../src/main/UserFacingError.ts'
import type { ProjectCheck } from '../../src/shared/workItems/checks.ts'
import {
  conversationRecordSchema,
  type Conversation,
  type ConversationReply,
  type ConversationRequest
} from '../../src/shared/conversations.ts'
import { implementationPlanSections } from '../../src/shared/workItems/implementationPlan.ts'
import type { WorkItemData } from '../../src/shared/projects.ts'
import { getWorkItemLifecycle } from '../../src/shared/workItems/workItemLifecycle.ts'
import { createConversationService } from './conversationService.ts'
import { startFakeCodex } from './startFakeCodex.ts'
import { waitFor } from './waitFor.ts'

type SuccessfulReply<Request extends ConversationRequest> = Extract<
  ConversationReply<Request['action']>,
  { ok: true }
>

export const target = { providerId: 'codex' as const, modelId: 'test-model', effort: null }
export const otherTarget = { ...target, modelId: 'another-model' }

const execute = promisify(execFile)
const plan = implementationPlanSections
  .map((heading) => `## ${heading}\n\nImplement yellow interface.`)
  .join('\n\n')
/** Reviews of this Project always have a failing check to report. */
export const reviewChecks: ProjectCheck[] = [
  { id: crypto.randomUUID(), name: 'Pass', script: 'node -e "console.log(123)"' },
  {
    id: crypto.randomUUID(),
    name: 'Fail',
    script: 'node -e "console.error(456); process.exit(1)"'
  }
]

let templateRepositoryPromise: Promise<string> | undefined

function getTemplateRepository(): Promise<string> {
  if (!templateRepositoryPromise) {
    templateRepositoryPromise = (async () => {
      const repository = await mkdtemp(join(tmpdir(), 'cubit-impl-repo-template-'))
      process.once('exit', () => {
        try {
          rmSync(repository, { recursive: true, force: true })
        } catch {
          // Best-effort temp cleanup at process exit.
        }
      })
      for (const name of ['method', 'alternative']) {
        await mkdir(join(repository, name), { recursive: true })
        await writeFile(join(repository, name, 'SKILL.md'), '# Implement accepted scope')
        await writeFile(
          join(repository, name, 'cubit-skill.json'),
          JSON.stringify({ slots: ['implementation'] })
        )
      }
      await writeFile(join(repository, 'base.txt'), 'base')
      await writeFile(join(repository, 'AGENTS.md'), 'Use project standards.')
      for (const args of [
        ['init'],
        ['config', 'user.name', 'Test'],
        ['config', 'user.email', 'test@example.com'],
        ['add', '.'],
        ['commit', '-m', 'Base']
      ])
        await execute('git', args, { cwd: repository, windowsHide: true })
      return repository
    })()
  }
  return templateRepositoryPromise
}

async function createRepository(repository: string): Promise<void> {
  await cp(await getTemplateRepository(), repository, { recursive: true })
}

/** An assisted Work Item with a plan proposal, in a Project with its own repository and checks. */
export class ImplementationFixture {
  readonly projects: ProjectService
  service!: ConversationService
  projectId!: string
  workItemId!: string
  planningId!: string
  proposalId!: string
  /** The Agent Run that holds the only slot. */
  slot: string | null = null
  /** What Runs said they were doing, in order. */
  readonly activities: string[] = []
  executionBlocked = false
  /** What GitHub says about the pull request of the Work Item. */
  pullRequest: 'none' | 'open' | 'conflict' = 'none'
  verifyPullRequestConnection?: () => Promise<void>
  publicationChanges = 0
  beforeSave?: BeforeSave
  /** Replaces the fake Codex for later Turns. */
  connect?: ConnectRuntime
  private readonly directory: string
  private readonly repository: string
  private readonly persistence: PersistenceService
  private readonly children: CodexProcess[] = []
  private readonly current = new Map<string, Conversation>()

  private constructor(directory: string) {
    this.directory = directory
    this.repository = join(directory, 'repository')
    this.persistence = new PersistenceService(join(directory, 'state'))
    this.projects = new ProjectService(this.persistence)
  }

  static async create(): Promise<ImplementationFixture> {
    const fixture = new ImplementationFixture(
      await mkdtemp(join(tmpdir(), 'cubit-implementation-conversation-'))
    )
    await createRepository(fixture.repository)
    await fixture.createWorkItem()
    fixture.service = fixture.createService()
    const loaded = await fixture.service.load()
    if (!loaded.ok) throw new Error(loaded.error.message)
    fixture.proposalId = await fixture.proposePlan()
    await fixture.selectSkill('method')
    return fixture
  }

  async close(): Promise<void> {
    await this.service.flush()
    await Promise.all(this.children.map((child) => child.stop()))
    await rm(this.directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }

  async git(args: string[], cwd = this.repository): Promise<string> {
    return (await execute('git', args, { cwd, windowsHide: true })).stdout.trim()
  }

  /** Sends a request that must succeed. */
  async run<Request extends ConversationRequest>(
    request: Request
  ): Promise<SuccessfulReply<Request>> {
    const reply = await this.service.request(request)
    if (!reply.ok) throw new Error(reply.error)
    return reply as SuccessfulReply<Request>
  }

  /** Sends a request that must be refused, and gives the reason. */
  async refusal(request: ConversationRequest): Promise<string> {
    const reply = await this.service.request(request)
    if (reply.ok) throw new Error(`${request.action} was not refused.`)
    return reply.error
  }

  latest(conversationId: string): Conversation {
    const conversation = this.current.get(conversationId)
    if (!conversation) throw new Error('The Conversation was never announced.')
    return conversation
  }

  async workItem(): Promise<WorkItemData> {
    return (await this.state()).workItems[0]
  }

  async lifecycle(): Promise<string> {
    const item = await this.workItem()
    return getWorkItemLifecycle(item.timeline, item.implementationRuns)
  }

  workspace(): Promise<string> {
    return this.projects.workspaces.directory(this.workItemId)
  }

  async setChecks(
    next: ProjectCheck[],
    commitInstructions = 'Project format: feat:'
  ): Promise<void> {
    const state = await this.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const project = state.projects.find(({ id }) => id === this.projectId)
    const reply = await this.projects.request({
      action: 'edit',
      projectId: this.projectId,
      checks: next,
      commitInstructions,
      base: { checks: project?.checks, commitInstructions: project?.commitInstructions }
    })
    if (!reply.ok) throw new Error(reply.error)
  }

  /** Selects the skill that new implementation Runs use. */
  async selectSkill(name: 'method' | 'alternative'): Promise<void> {
    const { projectId } = this
    const { compatibility, preset, presetConfigured } = await this.run({
      action: 'readPreset',
      projectId
    })
    await this.run({
      action: 'selectPresetSkill',
      projectId,
      slot: 'implementation',
      skillId: compatibility.find(({ skill }) => skill.name === name)!.skill.id,
      revision: presetConfigured ? preset.revision : 0
    })
  }

  /** Changes saved state as if the application had been closed, and opens it again. */
  async reopenWith(change: (state: PersistedAppState) => PersistedAppState): Promise<void> {
    // A pending save of the last Turn would otherwise overwrite the changed state.
    await this.service.flush()
    const saved = await this.persistence.update((state) => ({ ok: true, value: change(state) }))
    if (!saved.ok) throw new Error(saved.error.message)
    const loaded = await this.service.load()
    if (!loaded.ok) throw new Error(loaded.error.message)
  }

  /** Adds a completed planning Turn that proposes a plan. */
  async proposePlan(addition = ''): Promise<string> {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await this.reopenWith((state) => ({
      ...state,
      conversations: state.conversations.map((candidate) =>
        candidate.id === this.planningId
          ? conversationRecordSchema.parse({
              ...candidate,
              turns: [
                ...candidate.turns,
                {
                  id,
                  messages: [],
                  implementationPlan: `${plan}${addition}`,
                  status: 'completed',
                  error: null,
                  createdAt: now,
                  updatedAt: now
                }
              ]
            })
          : candidate
      )
    }))
    return id
  }

  /** Resolves once the latest of this many Turns is over, its slot is free, and post-turn work settled. */
  async finished(conversationId: string, turns: number): Promise<Conversation> {
    const conversation = await waitFor(() => {
      const current = this.current.get(conversationId)
      const over =
        current?.turns.length === turns &&
        !['starting', 'active'].includes(current.status) &&
        this.slot === null
      return over ? current : null
    })
    await this.service.settled(conversationId)
    return this.current.get(conversationId) ?? conversation
  }

  /** Accepts the first plan and waits until it is implemented. */
  async implement(): Promise<string> {
    const { conversation } = await this.run({
      action: 'acceptPlan',
      conversationId: this.planningId,
      proposalId: this.proposalId,
      target
    })
    await this.finished(conversation!.id, 1)
    return conversation!.id
  }

  /** Accepts the implementation and waits for the Review report. */
  async review(implementationId: string): Promise<string> {
    const { conversation } = await this.run({
      action: 'finishImplementation',
      conversationId: implementationId,
      target
    })
    await this.finished(conversation!.id, 1)
    return conversation!.id
  }

  async state(): Promise<PersistedAppState> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    return state.value
  }

  private async createWorkItem(): Promise<void> {
    const project = await this.projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'theme',
      repositoryLocation: this.repository
    })
    if (!project.ok) throw new Error(project.error)
    this.projectId = project.project.id
    await this.setChecks(reviewChecks)
    const created = await this.projects.request({
      action: 'createWorkItem',
      projectId: this.projectId,
      name: 'Yellow interface',
      description: '',
      assistanceMode: true
    })
    if (!created.ok) throw new Error(created.error)
    this.workItemId = (await this.state()).workItems[0].id
    this.planningId = crypto.randomUUID()
    const now = new Date().toISOString()
    const planning = conversationRecordSchema.parse({
      id: this.planningId,
      projectId: this.projectId,
      title: 'Yellow interface',
      titleIsCustom: true,
      purpose: 'planning',
      workItemId: this.workItemId,
      turns: [],
      selectedTurnId: null,
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null },
      target
    })
    const saved = await this.persistence.update((state) => ({
      ok: true,
      value: { ...state, conversations: [planning] }
    }))
    if (!saved.ok) throw new Error(saved.error.message)
  }

  private createService(): ConversationService {
    return createConversationService({
      executionDirectory: async () => this.repository,
      connect: async (requested, signal) => {
        if (this.connect) return this.connect(requested, signal)
        const child = startFakeCodex('implementation', this.repository)
        this.children.push(child)
        return { process: child }
      },
      emit: ({ conversation }) => this.current.set(conversation.id, conversation),
      emitPublicationChanged: () => {
        this.publicationChanges++
      },
      persistence: this.persistence,
      targets: () =>
        [target, otherTarget].map((option) => ({
          ...option,
          name: option.modelId,
          efforts: null,
          defaultEffort: null
        })),
      defaultTarget: () => target,
      claimRun: (id) => {
        if (this.slot) throw new UserFacingError('An Agent Run is already active.')
        this.slot = id
      },
      releaseRun: (id) => {
        if (this.slot === id) this.slot = null
      },
      describeRun: (_id, read) => {
        const { activity } = read()
        if (this.activities.at(-1) !== activity) this.activities.push(activity)
      },
      workItemDirectory: (id) => this.projects.workspaces.directory(id),
      locateWorkItemDirectory: (id) => this.projects.workspaces.locate(id),
      prepareWorkItemDirectory: (id) => this.projects.workspaces.prepare(id),
      prepareWorkItemForExecution: async () => {
        if (this.executionBlocked) throw new UserFacingError('Task source blocks execution.')
      },
      openPullRequest: async () =>
        this.pullRequest === 'none'
          ? null
          : { mergeState: this.pullRequest === 'conflict' ? 'dirty' : 'blocked' },
      verifyPullRequestConnection: async () => {
        if (!this.verifyPullRequestConnection)
          throw new UserFacingError('Connect this Project to GitHub in Project settings.')
        await this.verifyPullRequestConnection()
      },
      beforeSave: (files) => this.beforeSave?.(files) ?? null
    })
  }
}
