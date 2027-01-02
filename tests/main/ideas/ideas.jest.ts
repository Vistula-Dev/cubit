import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { CodexProcess } from '../../../src/main/providers/codex/CodexProcess.ts'
import type {
  Idea,
  IdeaReply,
  IdeaRequest,
  SpecificationContent
} from '../../../src/shared/ideas/ideas.ts'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import type { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { createConversationService } from '../../support/conversationService.ts'
import { IdeaService } from '../../../src/main/ideas/IdeaService.ts'
import type { Conversation, ConversationSkillsEvent } from '../../../src/shared/conversations.ts'
import { startFakeCodex } from '../../support/startFakeCodex.ts'
import type { DiscussionContext } from '../../../src/shared/ideas/discussionContext.ts'
import type { ResearchBaseline } from '../../../src/shared/ideas/researchBaseline.ts'
import { waitFor } from '../../support/waitFor.ts'

let directory: string
let persistence: PersistenceService
let conversations: ConversationService
let ideas: IdeaService
let runtime: CodexProcess | undefined

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-ideas-'))
  persistence = new PersistenceService(directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => {
      throw new Error('No runtime needed for creation.')
    },
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
})

afterEach(async () => {
  jest.restoreAllMocks()
  await ideas.generation.cancelAll()
  await conversations.flush()
  await runtime?.stop()
  runtime = undefined
  await rm(directory, { recursive: true, force: true })
})

async function savedIdeas(): Promise<Idea[]> {
  const reply = await ideas.request({ action: 'state' })
  if (!reply.ok) throw new Error(reply.error)
  return reply.ideas
}

async function command(input: IdeaRequest): Promise<Idea> {
  const reply = await ideas.request(input)
  if (!reply.ok) throw new Error(reply.error)
  return (await savedIdeas())[0]
}

async function waitForTurn(id: string): Promise<string> {
  const conversation = await waitFor(async () => {
    const reply = await conversations.request({ action: 'read', conversationId: id })
    return reply.ok && reply.conversation?.status === 'completed' && reply.conversation
  })
  return conversation.turns.at(-1)!.assistantText
}

test('personal Turns stay read-only and Project attachment replaces sessions with retained source context', async () => {
  runtime = startFakeCodex('ideas', directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence
  })
  projects.connect({ conversationActive: () => conversations.hasActiveTurn() })
  ideas = new IdeaService(persistence, projects, conversations)
  const idea = await command({ action: 'create', title: 'Discovery', objective: 'Keep evidence' })
  const conversationId = idea.conversationIds[0]
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt: 'Original personal evidence',
      permission: 'allowAll'
    })
  ).toMatchObject({ ok: true })
  const personal = JSON.parse(await waitForTurn(conversationId))
  expect(personal.cwd).toBe(join(directory, 'advisory', idea.id))
  expect(personal.instructions).toContain('external side effects')
  expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
    ok: true,
    conversation: {
      turns: [{ activities: [expect.objectContaining({ type: 'userInput', status: 'declined' })] }]
    }
  })
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projectReply = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!projectReply.ok) throw new Error(projectReply.error)
  const projectId = projectReply.project.id
  await command({ action: 'attach', ideaId: idea.id, projectId })
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt: 'Use repository evidence',
      permission: 'allowAll'
    })
  ).toMatchObject({ ok: true })
  const attached = JSON.parse(await waitForTurn(conversationId))
  expect(attached.cwd).toBe(directory)
  expect(attached.prompt).toContain('Original personal evidence')
  expect(attached.prompt).toContain(conversationId)
  expect(attached.prompt).toContain('Current request:\nUse repository evidence')
  expect(attached.instructions).not.toContain('Original personal evidence')
  expect(await projects.request({ action: 'delete', projectId })).toMatchObject({
    ok: false,
    error: expect.stringContaining('Idea')
  })
  expect(await conversations.request({ action: 'delete', conversationId })).toMatchObject({
    ok: false
  })
  expect(
    await conversations.request({ action: 'promote', conversationId, turnId: randomUUID() })
  ).toMatchObject({ ok: false })
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt: 'Switch branch',
      branch: 'other'
    })
  ).toMatchObject({ ok: false })
  const state = await persistence.load()
  expect(state).toMatchObject({ ok: true, value: { workItems: [] } })

  const secondDirectory = join(directory, 'second-project')
  await mkdir(secondDirectory)
  await promisify(execFile)('git', ['init', secondDirectory], { windowsHide: true })
  const second = await projects.request({
    action: 'create',
    name: 'Other repo',
    description: '',
    color: 'theme',
    repositoryLocation: secondDirectory
  })
  if (!second.ok) throw new Error(second.error)
  await command({ action: 'attach', ideaId: idea.id, projectId: second.project.id })
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt: 'Discuss the second checkout'
    })
  ).toMatchObject({ ok: true })
  const reassigned = JSON.parse(await waitForTurn(conversationId))
  expect(reassigned.cwd).toBe(secondDirectory)
  expect(reassigned.prompt).toBe('Discuss the second checkout')
  expect(reassigned.instructions).not.toContain('Use repository evidence')
  expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
    ok: true,
    conversation: {
      turns: expect.arrayContaining([
        expect.objectContaining({ prompt: 'Use repository evidence' })
      ])
    }
  })
})

test('each Idea Turn records the commit and local changes that it read', async () => {
  const repository = join(directory, 'research-repository')
  const git = (...args: string[]): Promise<unknown> =>
    promisify(execFile)(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
      { cwd: repository, windowsHide: true }
    )
  await mkdir(repository)
  await git('init', '-b', 'dev')
  await writeFile(join(repository, 'a.txt'), 'a')
  await writeFile(join(repository, 'b.txt'), 'b')

  runtime = startFakeCodex('ideas', directory)
  let whileReading = async (): Promise<void> => {}
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => {
      await whileReading()
      return { process: runtime! }
    },
    persistence
  })
  projects.connect({ conversationActive: () => conversations.hasActiveTurn() })
  ideas = new IdeaService(persistence, projects, conversations)
  const idea = await command({ action: 'create', title: 'Research', objective: 'Read the login' })
  const [conversationId] = idea.conversationIds
  const research = async (prompt: string): Promise<ResearchBaseline | null | undefined> => {
    expect(await conversations.request({ action: 'send', conversationId, prompt })).toMatchObject({
      ok: true
    })
    await waitForTurn(conversationId)
    await conversations.flush()
    const reply = await conversations.request({ action: 'read', conversationId })
    return reply.ok ? reply.conversation?.turns.at(-1)?.researchBaseline : undefined
  }
  const next = { action: 'researchBaseline', ideaId: idea.id } as const

  expect(await research('Before any repository')).toBeNull()
  expect(await ideas.request(next)).toEqual({ ok: true, researchBaseline: null })

  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: repository
  })
  if (!project.ok) throw new Error(project.error)
  await command({ action: 'attach', ideaId: idea.id, projectId: project.project.id })
  expect(await research('Without commits')).toMatchObject({
    head: { kind: 'branch', name: 'dev', commit: null },
    uncommittedFiles: 2,
    changedDuringResearch: false
  })

  await git('add', '-A')
  await git('commit', '-m', 'first')
  await writeFile(join(repository, 'a.txt'), 'edited')
  await writeFile(join(repository, 'b.txt'), 'edited')
  const { stdout } = await promisify(execFile)('git', ['rev-parse', 'HEAD'], { cwd: repository })
  const expected = {
    projectId: project.project.id,
    source: 'live',
    head: { kind: 'branch', name: 'dev', commit: stdout.trim() },
    uncommittedFiles: 2
  }
  expect(await ideas.request(next)).toMatchObject({ ok: true, researchBaseline: expected })
  expect(await research('With two edited files')).toMatchObject({
    ...expected,
    changedDuringResearch: false
  })

  whileReading = async () => {
    await git('commit', '-am', 'second')
  }
  expect(await research('While somebody commits')).toMatchObject({
    ...expected,
    changedDuringResearch: true
  })
  const saved = await persistence.load()
  expect(
    saved.ok && saved.value?.conversations[0].turns.map(({ researchBaseline }) => researchBaseline)
  ).toMatchObject([
    null,
    { changedDuringResearch: false },
    { changedDuringResearch: false },
    { changedDuringResearch: true }
  ])
})

test('a message is not sent if its Idea changes while the runtime connects', async () => {
  runtime = startFakeCodex('ideas', directory)
  const projects = new ProjectService(persistence)
  let ideaId = ''
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => {
      const reply = await ideas.request({
        action: 'addQuestion',
        ideaId,
        text: 'Which format is allowed?',
        blocking: true
      })
      if (!reply.ok) throw new Error(reply.error)
      return { process: runtime! }
    },
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
  const idea = await command({ action: 'create', title: 'Formats', objective: 'Pick a format' })
  ideaId = idea.id
  const [conversationId] = idea.conversationIds
  expect(
    await conversations.request({ action: 'send', conversationId, prompt: 'Use the old answer' })
  ).toMatchObject({ ok: false, error: expect.stringContaining('The Idea changed') })
  expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
    ok: true,
    conversation: { turns: [{ prompt: 'Use the old answer', status: 'failed', assistantText: '' }] }
  })
})

test('derived Work Items lock Project association and Project-owned Ideas start with repository context', async () => {
  const execute = promisify(execFile)
  const projects = new ProjectService(persistence)
  await execute('git', ['init', directory], { windowsHide: true })
  const first = await projects.request({
    action: 'create',
    name: 'First',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  const second = await projects.request({
    action: 'create',
    name: 'Second',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!first.ok || !second.ok) throw new Error('Could not create Projects')
  const projectId = first.project.id
  const otherProjectId = second.project.id
  const idea = await command({
    action: 'create',
    title: 'Project discovery',
    objective: 'Preserve derivation',
    projectId
  })
  expect(idea.projectId).toBe(projectId)
  const created = await projects.request({
    action: 'createWorkItem',
    projectId,
    name: 'Derived item',
    description: '',
    assistanceMode: true
  })
  if (!created.ok) throw new Error(created.error)
  expect(
    (
      await persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) => ({
            ...item,
            sourceSpecification: { ideaId: idea.id, revisionId: randomUUID() }
          }))
        }
      }))
    ).ok
  ).toBe(true)
  expect(
    await ideas.request({ action: 'attach', ideaId: idea.id, projectId: otherProjectId })
  ).toMatchObject({ ok: false, error: expect.stringContaining('derived Work Items') })
  const retained = await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(retained.projectId).toBe(projectId)
  expect(await projects.request({ action: 'state' })).toMatchObject({
    ok: true,
    workItems: [expect.objectContaining({ name: 'Derived item' })]
  })
})

test('discarded question suggestions persist without creating tracked questions', async () => {
  let idea = await command({
    action: 'create',
    title: 'Question suggestions',
    objective: 'Clarify the goal'
  })
  idea = await command({ action: 'dismissQuestion', ideaId: idea.id, text: 'Which format?' })
  idea = await command({ action: 'dismissQuestion', ideaId: idea.id, text: 'Which format?' })
  expect(idea.dismissedQuestions).toEqual(['Which format?'])
  expect(idea.questions).toEqual([])
  const restored = await new PersistenceService(directory).load()
  expect(restored.ok && restored.value.ideas[0].dismissedQuestions).toEqual(['Which format?'])
  await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(
    await ideas.request({ action: 'dismissQuestion', ideaId: idea.id, text: 'Other?' })
  ).toMatchObject({ ok: false })
})

test('a new discussion uses the requested Model Target and its ID is returned', async () => {
  const projects = new ProjectService(persistence)
  const option = { providerId: 'codex' as const, name: 'Test', efforts: null, defaultEffort: null }
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => {
      throw new Error('No Turn is expected.')
    },
    persistence,
    targets: () => ['default-model', 'other-model'].map((modelId) => ({ ...option, modelId }))
  })
  ideas = new IdeaService(persistence, projects, conversations)
  const idea = await command({ action: 'create', title: 'Research', objective: 'Compare models' })
  const target = { providerId: 'codex' as const, modelId: 'other-model', effort: null }
  const reply = await ideas.request({ action: 'startDiscussion', ideaId: idea.id, target })
  if (!reply.ok) throw new Error(reply.error)
  const { conversationId } = reply
  expect((await savedIdeas())[0].conversationIds).toEqual([...idea.conversationIds, conversationId])
  expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
    conversation: { target }
  })
  expect(
    await ideas.request({
      action: 'startDiscussion',
      ideaId: idea.id,
      target: { ...target, modelId: 'unavailable-model' }
    })
  ).toEqual({ ok: false, error: 'Choose an available Model Target.' })
})

test('focused findings retain evidence and conflicting proposals require explicit human adoption', async () => {
  runtime = startFakeCodex('ideas', directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
  let idea = await command({ action: 'create', title: 'Research', objective: 'Reconcile evidence' })
  idea = await command({ action: 'startDiscussion', ideaId: idea.id, title: 'Storage research' })
  const conversationId = idea.conversationIds[1]
  await conversations.request({ action: 'send', conversationId, prompt: 'Compare storage' })
  await waitForTurn(conversationId)
  const reply = await conversations.request({ action: 'read', conversationId })
  if (!reply.ok || !reply.conversation) throw new Error('Missing Conversation')
  const turn = reply.conversation.turns[0]
  const source = { conversationId, turnId: turn.id, messageId: turn.messages.at(-1)!.id }
  idea = await command({
    action: 'propose',
    ideaId: idea.id,
    text: 'Use SQLite',
    sources: [source]
  })
  idea = await command({
    action: 'propose',
    ideaId: idea.id,
    text: 'Use JSON files',
    sources: [source]
  })
  expect(idea.findings.map((finding) => finding.status)).toEqual(['proposed', 'proposed'])
  idea = await command({
    action: 'decide',
    ideaId: idea.id,
    findingId: idea.findings[0].id,
    status: 'adopted'
  })
  expect(idea.findings.map((finding) => finding.status)).toEqual(['adopted', 'proposed'])
  expect(idea.findings[0].sources).toEqual([source])
  expect(
    await ideas.request({
      action: 'propose',
      ideaId: idea.id,
      text: 'Invalid evidence',
      sources: [{ ...source, messageId: randomUUID() }]
    })
  ).toMatchObject({ ok: false })
  await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(
    await conversations.request({ action: 'send', conversationId, prompt: 'Do more' })
  ).toMatchObject({ ok: false })
  const reopened = await command({ action: 'archive', ideaId: idea.id, archived: false })
  expect(reopened.findings).toEqual(idea.findings)
  expect(reopened.conversationIds).toEqual(idea.conversationIds)
})

function specification(): SpecificationContent {
  return {
    problem: 'Discovery needs durability',
    intendedBehavior: 'Restore evidence after restart',
    requirements: [
      {
        id: randomUUID(),
        number: 1,
        text: 'Persist Ideas',
        acceptanceCriteria: [
          { id: randomUUID(), number: 1, text: 'An Idea reopens after restart', sources: [] }
        ],
        sources: [],
        decisionIds: [],
        questionIds: []
      }
    ],
    constraints: 'Local storage',
    nonGoals: 'Cloud synchronization',
    decisionIds: [],
    sources: []
  }
}

test('review is atomic for an exact revision and cannot bypass blocking or changed questions', async () => {
  let idea = await command({
    action: 'create',
    title: 'Specification',
    objective: 'Review exact content'
  })
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which storage?',
    blocking: true
  })
  const content = specification()
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: null,
    content
  })
  const first = idea.revisions[0]
  expect(
    await ideas.request({ action: 'reviewSpecification', ideaId: idea.id, revisionId: first.id })
  ).toMatchObject({ ok: false, error: 'Answer blocking question “Which storage?”' })
  idea = await command({
    action: 'answer',
    ideaId: idea.id,
    questionId: idea.questions[0].id,
    answer: 'JSON'
  })
  expect(
    await ideas.request({ action: 'reviewSpecification', ideaId: idea.id, revisionId: first.id })
  ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: first.id,
    content
  })
  const second = idea.revisions[1]
  expect(
    await ideas.request({ action: 'reviewSpecification', ideaId: idea.id, revisionId: first.id })
  ).toMatchObject({ ok: false })
  idea = await command({ action: 'reviewSpecification', ideaId: idea.id, revisionId: second.id })
  const accepted = structuredClone(idea.revisions[1])
  expect(accepted.reviewedAt).not.toBeNull()
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: second.id,
    content: { ...content, nonGoals: 'Remote publication' }
  })
  expect(idea.revisions[1]).toEqual(accepted)
  expect(idea.revisions[2].reviewedAt).toBeNull()
  expect(idea.revisions[2].content.requirements[0].id).toBe(content.requirements[0].id)
  expect(
    await ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: second.id,
      content
    })
  ).toMatchObject({ ok: false })
  const current = idea.revisions[2]
  const [review, edit] = await Promise.all([
    ideas.request({ action: 'reviewSpecification', ideaId: idea.id, revisionId: current.id }),
    ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: current.id,
      content
    })
  ])
  expect(review.ok).toBe(true)
  expect(edit.ok && (await savedIdeas())[0].revisions.at(-1)?.reviewedAt).toBeNull()
})

test('unchanged specifications cannot create duplicate revisions, including after review', async () => {
  let idea = await command({ action: 'create', objective: 'Avoid duplicate revisions' })
  const content = specification()
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: null,
    content
  })
  const first = idea.revisions[0]
  const saveAgain = (): Promise<IdeaReply> =>
    ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: first.id,
      content
    })
  expect(await saveAgain()).toMatchObject({
    ok: false,
    error: expect.stringContaining('No specification changes')
  })
  idea = await command({ action: 'reviewSpecification', ideaId: idea.id, revisionId: first.id })
  const reviewed = structuredClone(idea.revisions[0])
  expect(await saveAgain()).toMatchObject({ ok: false })
  idea = await command({ action: 'state' })
  expect(idea.revisions).toEqual([reviewed])
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which format?',
    blocking: true
  })
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: first.id,
    content
  })
  expect(idea.revisions).toHaveLength(2)
  expect(idea.revisions[1].questions).toEqual(idea.questions)
  idea = await command({
    action: 'answer',
    ideaId: idea.id,
    questionId: idea.questions[0].id,
    answer: 'JSON'
  })
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: idea.revisions[1].id,
    content
  })
  expect(idea.revisions).toHaveLength(3)
  expect(idea.revisions[2].questions[0].answer).toBe('JSON')
})

test('a personal Idea and its main Conversation restore without a Git Project', async () => {
  const created = await ideas.request({
    action: 'create',
    title: 'Explore offline planning',
    objective: 'Plan without a repository'
  })
  if (!created.ok) throw new Error(created.error)
  expect(created).toMatchObject({ ok: true })
  if (!created.ok) return
  expect(await savedIdeas()).toHaveLength(1)
  const idea = (await savedIdeas())[0]
  expect(idea.projectId).toBeNull()
  expect(idea.conversationIds).toHaveLength(1)
  const restored = new IdeaService(
    new PersistenceService(directory),
    new ProjectService(persistence),
    conversations
  )
  expect(await restored.request({ action: 'state' })).toEqual({ ok: true, ideas: [idea] })
  expect(await persistence.load()).toMatchObject({ ok: true, value: { projects: [] } })
  expect(await conversations.load()).toEqual({ ok: true, value: undefined })
  expect(
    await conversations.request({ action: 'read', conversationId: idea.conversationIds[0] })
  ).toMatchObject({
    ok: true,
    conversation: { projectId: null, title: 'Explore offline planning' }
  })
  expect(
    await ideas.request({
      action: 'create',
      title: 'Unsafe',
      objective: 'Escape',
      directory: 'C:\\'
    })
  ).toMatchObject({ ok: false, error: 'Invalid Idea request.' })
})

async function prepareDraft(
  title = 'Draft from discussion',
  skillEvents?: ConversationSkillsEvent[]
): Promise<Idea> {
  runtime = startFakeCodex('ideas', directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence,
    targets: () => [
      {
        providerId: 'codex',
        modelId: 'test-model',
        name: 'Test',
        efforts: null,
        defaultEffort: null
      }
    ],
    defaultTarget: () => ({ providerId: 'codex', modelId: 'test-model', effort: null }),
    emitSkills: (event) => skillEvents?.push(event)
  })
  ideas = new IdeaService(persistence, projects, conversations)
  const idea = await command({ action: 'create', title, objective: 'Identify action colors' })
  await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Use indigo for primary actions'
  })
  await waitForTurn(idea.conversationIds[0])
  return idea
}

test('Project defaults require discussion and only suggest values without creating or attaching a Project', async () => {
  const idea = await prepareDraft()
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  const before = await persistence.load()
  const result = await ideas.request({
    action: 'projectDefaults',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  })
  expect(result).toMatchObject({
    ok: true,
    projectDefaults: {
      name: 'Action Tracker',
      description: 'A TypeScript desktop application for tracking actions.'
    }
  })
  expect(await persistence.load()).toEqual(before)
  const fresh = await ideas.request({ action: 'create', objective: 'No discussion yet' })
  if (!fresh.ok) throw new Error(fresh.error)
  const untouched = (await savedIdeas()).at(-1)!
  expect(
    await ideas.request({
      action: 'projectDefaults',
      ideaId: untouched.id,
      conversationId: untouched.conversationIds[0]
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('Discuss') })
})

test('Idea generation validates an explicitly selected Model Target', async () => {
  const idea = await prepareDraft()
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  expect(
    await ideas.request({
      action: 'projectDefaults',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0],
      target: { providerId: 'codex', modelId: 'unavailable-model', effort: null }
    })
  ).toMatchObject({ ok: false, error: 'Choose an available Model Target.' })
})

test('invalid Project defaults are rejected and can be retried without side effects', async () => {
  const idea = await prepareDraft('Bad project defaults')
  const request = {
    action: 'projectDefaults',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  } as const
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await ideas.request(request)).toMatchObject({
      ok: false,
      error: expect.stringContaining('invalid content')
    })
  }
  expect(await persistence.load()).toMatchObject({
    ok: true,
    value: { projects: [], ideas: [expect.objectContaining({ projectId: null })] }
  })
})

test('attaching an Idea refreshes its catalog in the new main-owned Project directory', async () => {
  const skillEvents: ConversationSkillsEvent[] = []
  const idea = await prepareDraft('Attachment catalog', skillEvents)
  await mkdir(join(directory, 'method'))
  await writeFile(join(directory, 'method/SKILL.md'), '# Project method')
  const initial = await conversations.request({
    action: 'listSkills',
    conversationId: idea.conversationIds[0]
  })
  expect(initial.ok && initial.skills![0].path).toBe(
    join(directory, 'advisory', idea.id, 'method/SKILL.md')
  )
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projects = new ProjectService(persistence)
  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!project.ok) throw new Error(project.error)
  await command({ action: 'attach', ideaId: idea.id, projectId: project.project!.id })
  await waitFor(() => skillEvents.length)
  expect(skillEvents.at(-1)?.scopeId).toBe(idea.conversationIds[0])
  expect(skillEvents.at(-1)?.skills[0].path).toBe(join(directory, 'method/SKILL.md'))
  const secondDirectory = join(directory, 'second-project')
  await mkdir(secondDirectory)
  await promisify(execFile)('git', ['init', secondDirectory], { windowsHide: true })
  const secondProject = await projects.request({
    action: 'create',
    name: 'Second',
    description: '',
    color: 'theme',
    repositoryLocation: secondDirectory
  })
  if (!secondProject.ok) throw new Error(secondProject.error)
  skillEvents.length = 0
  await command({ action: 'attach', ideaId: idea.id, projectId: secondProject.project!.id })
  await waitFor(() => skillEvents.length)
  expect(skillEvents.at(-1)?.skills[0].path).toBe(join(secondDirectory, 'method/SKILL.md'))
})

test('Idea discovery dispatches and pins the Project method across preset changes', async () => {
  let idea = await prepareDraft()
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projects = new ProjectService(persistence)
  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!project.ok) throw new Error(project.error)
  const projectId = project.project!.id
  idea = await command({ action: 'attach', ideaId: idea.id, projectId })
  await mkdir(join(directory, 'method'))
  await writeFile(join(directory, 'method/SKILL.md'), '# Discover')
  await writeFile(
    join(directory, 'method/cubit-skill.json'),
    JSON.stringify({ slots: ['discovery'] })
  )
  const listed = await conversations.request({ action: 'readPreset', projectId })
  if (!listed.ok) throw new Error(listed.error)
  const skill = listed.compatibility![0].skill
  expect(
    (
      await conversations.request({
        action: 'selectPresetSkill',
        projectId,
        slot: 'discovery',
        skillId: skill.id,
        revision: 0
      })
    ).ok
  ).toBe(true)
  idea = await command({
    action: 'startDiscussion',
    ideaId: idea.id,
    title: 'New discovery attempt'
  })
  const conversationId = idea.conversationIds.at(-1)!
  expect(
    (
      await conversations.request({
        action: 'send',
        conversationId,
        prompt: 'Discover with method'
      })
    ).ok
  ).toBe(true)
  await waitForTurn(conversationId)
  const first = await conversations.request({ action: 'read', conversationId })
  expect(first.ok && first.conversation?.turns.at(-1)?.method).toMatchObject({
    slot: 'discovery',
    presetRevision: 1,
    dispatched: [skill.id]
  })
  expect(
    (
      await conversations.request({
        action: 'selectPreset',
        projectId,
        name: 'Superpowers',
        revision: 1
      })
    ).ok
  ).toBe(true)
  expect(
    (await conversations.request({ action: 'send', conversationId, prompt: 'Continue discovery' }))
      .ok
  ).toBe(true)
  await waitForTurn(conversationId)
  const continued = await conversations.request({ action: 'read', conversationId })
  expect(continued.ok && continued.conversation?.turns.at(-1)?.method).toMatchObject({
    slot: 'discovery',
    presetRevision: 1,
    dispatched: [skill.id]
  })

  const methodWhile = async (project: boolean): Promise<unknown> => {
    await command({
      action: 'changeContext',
      ideaId: idea.id,
      conversationId,
      context: { mode: 'shared', project },
      keepMessages: true
    })
    await discuss(conversationId, 'Continue')
    return (await savedDiscussion(conversationId)).turns.at(-1)?.method
  }
  expect(await methodWhile(false)).toBeUndefined()
  expect(await methodWhile(true)).toMatchObject({ presetRevision: 1, dispatched: [skill.id] })
})

test('an Idea without a Project keeps the skill that a message named', async () => {
  connectCodex()
  const idea = await command({ action: 'create', objective: 'Keep user notes' })
  const [conversationId] = idea.conversationIds
  for (const root of [directory, join(directory, 'advisory', idea.id)]) {
    await mkdir(join(root, 'method'), { recursive: true })
    await writeFile(join(root, 'method/SKILL.md'), '# Discover')
    await writeFile(join(root, 'method/cubit-skill.json'), JSON.stringify({ slots: ['discovery'] }))
  }

  await discuss(conversationId, '$spec-method Discover')
  await discuss(conversationId, 'Continue')

  const [first, second] = (await savedDiscussion(conversationId)).turns
  expect(first.method?.selected).toHaveLength(1)
  expect(second.method?.selected).toEqual(first.method?.selected)
})

test('automatic specification drafting uses the Project method with retained native dispatch history', async () => {
  let idea = await prepareDraft()
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projects = new ProjectService(persistence)
  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!project.ok) throw new Error(project.error)
  idea = await command({ action: 'attach', ideaId: idea.id, projectId: project.project!.id })
  await mkdir(join(directory, 'method'))
  await writeFile(join(directory, 'method/SKILL.md'), '# Propose a specification')
  await writeFile(
    join(directory, 'method/cubit-skill.json'),
    JSON.stringify({ slots: ['specification'] })
  )
  const listed = await conversations.request({
    action: 'readPreset',
    projectId: project.project!.id
  })
  if (!listed.ok) throw new Error(listed.error)
  const skill = listed.compatibility![0].skill
  expect(
    (
      await conversations.request({
        action: 'selectPresetSkill',
        projectId: project.project!.id,
        slot: 'specification',
        skillId: skill.id,
        revision: 0
      })
    ).ok
  ).toBe(true)
  const generated = await ideas.request({
    action: 'generateSpecification',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    baseRevisionId: null
  })
  expect(generated.ok && generated.generatedContent?.requirements[0].text).toBe(
    'Use indigo for primary actions'
  )
  const state = await persistence.load()
  if (!state.ok) throw new Error(state.error.message)
  expect(state.value.ideas[0].revisions).toEqual([])
  const attempt = state.value.conversations.find(({ sourceIdeaId }) => sourceIdeaId === idea.id)!
  expect(attempt.turns[0].method).toMatchObject({
    slot: 'specification',
    presetRevision: 1,
    dispatched: [skill.id]
  })
  expect(
    await conversations.request({
      action: 'send',
      conversationId: attempt.id,
      prompt: 'Implement now',
      permission: 'allowAll'
    })
  ).toEqual({ ok: false, error: expect.stringContaining('read-only') })
})

test('generating from discussion returns an editable sourced draft without saving or approving anything', async () => {
  let idea = await prepareDraft()
  idea = await command({ action: 'startDiscussion', ideaId: idea.id, title: 'Color research' })
  const conversationId = idea.conversationIds[1]
  await conversations.request({
    action: 'send',
    conversationId,
    prompt: 'Use teal instead of indigo'
  })
  const researchContext = JSON.parse(await waitForTurn(conversationId))
  expect(researchContext.instructions).toContain('Use indigo for primary actions')
  const correction = await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Use blue instead of teal'
  })
  expect(correction).toMatchObject({ ok: true })
  const returnedContext = JSON.parse(await waitForTurn(idea.conversationIds[0]))
  expect(returnedContext.instructions).toContain('Use teal instead of indigo')
  const shutdownFlush = jest.spyOn(conversations, 'flush')
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which dark theme?',
    blocking: true
  })
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  const before = await persistence.load()
  const reply = await ideas.request({
    action: 'generateSpecification',
    ideaId: idea.id,
    conversationId,
    baseRevisionId: null
  })
  if (!reply.ok || !reply.generatedContent) throw new Error(JSON.stringify(reply))
  expect(reply.generatedContent).toMatchObject({
    problem: 'Identify action colors',
    intendedBehavior: 'Use blue instead of teal',
    constraints: 'Which dark theme?',
    decisionIds: [],
    requirements: [
      {
        text: 'Use blue instead of teal',
        sources: [expect.objectContaining({ conversationId: idea.conversationIds[0] })]
      }
    ]
  })
  expect((await savedIdeas())[0]).toMatchObject({
    findings: [],
    revisions: [],
    questions: [{ answer: null }]
  })
  const after = await persistence.load()
  if (!before.ok || !after.ok) throw new Error('State unavailable')
  expect(after.value).toEqual({
    ...before.value,
    ideas: before.value.ideas.map((record) =>
      record.id === idea.id
        ? {
            ...record,
            specificationCounters: { requirement: 1, criterion: 1 },
            generatedSpecification: {
              content: reply.generatedContent,
              method: expect.objectContaining({ slot: 'specification' })
            }
          }
        : record
    )
  })
  expect(shutdownFlush).not.toHaveBeenCalled()
  shutdownFlush.mockRestore()
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: null,
    content: reply.generatedContent
  })
  expect(idea.revisions[0].reviewedAt).toBeNull()
  const regenerated = await ideas.request({
    action: 'generateSpecification',
    ideaId: idea.id,
    conversationId,
    baseRevisionId: idea.revisions[0].id
  })
  expect(regenerated.ok && regenerated.generatedContent?.requirements[0]).toMatchObject({
    id: reply.generatedContent.requirements[0].id,
    number: 1,
    acceptanceCriteria: [
      expect.objectContaining({
        id: reply.generatedContent.requirements[0].acceptanceCriteria[0].id,
        number: 1
      })
    ]
  })
  expect(
    await ideas.request({
      action: 'generateSpecification',
      ideaId: idea.id,
      conversationId,
      baseRevisionId: null
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
})

test.each(['Bad JSON', 'Bad source', 'Bad requirement', 'Bad criterion', 'Missing evidence'])(
  'invalid generated output is rejected without changing the Idea: %s',
  async (title) => {
    const idea = await prepareDraft(title)
    const reply = await ideas.request({
      action: 'generateSpecification',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0],
      baseRevisionId: null
    })
    expect(reply).toMatchObject({ ok: false })
    const retained = await command({ action: 'state' })
    expect(retained.revisions).toEqual([])
  }
)

test('generation does not block Idea commands and rejects a result when its input changes', async () => {
  const idea = await prepareDraft()
  let release!: (content: SpecificationContent) => void
  let started!: () => void
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })
  const generated = new Promise<SpecificationContent>((resolve) => {
    release = resolve
  })
  jest.spyOn(ideas.generation, 'draftSpecification').mockImplementation(() => {
    started()
    return generated.then((content) => ({ content }))
  })
  const pending = ideas.request({
    action: 'generateSpecification',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    baseRevisionId: null
  })
  await ready
  await command({
    action: 'edit',
    ideaId: idea.id,
    title: idea.title,
    objective: 'A different outcome'
  })
  release(specification())
  expect(await pending).toMatchObject({
    ok: false,
    error: expect.stringContaining('changed while drafting')
  })
  expect((await command({ action: 'state' })).revisions).toEqual([])
})

test('discussion extraction prepares sourced content and human answers without adopting or rewriting saved data', async () => {
  let idea = await prepareDraft()
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which format?',
    blocking: true
  })
  await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Use JSON'
  })
  await waitForTurn(idea.conversationIds[0])
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  const before = await persistence.load()
  const reply = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  })
  if (!reply.ok || !reply.discussionSuggestions) throw new Error(JSON.stringify(reply))
  expect(reply.discussionSuggestions).toMatchObject({
    title: 'Extracted title',
    objective: 'Extracted objective',
    providerId: 'codex',
    modelId: 'test-model',
    findings: [{ text: 'Use JSON', providerId: 'codex', modelId: 'test-model' }],
    questions: [{ text: 'What should be verified?', providerId: 'codex', modelId: 'test-model' }],
    answers: [
      {
        questionId: idea.questions[0].id,
        answer: 'JSON',
        providerId: 'codex',
        modelId: 'test-model'
      }
    ]
  })
  const after = await persistence.load()
  if (!before.ok || !after.ok) throw new Error('State unavailable')
  expect(after.value).toEqual({
    ...before.value,
    ideas: before.value.ideas.map((record) =>
      record.id === idea.id ? { ...record, suggestions: reply.discussionSuggestions } : record
    )
  })
  const suggestion = reply.discussionSuggestions.answers[0]
  idea = await command({
    action: 'confirmAnswer',
    ideaId: idea.id,
    questionId: suggestion.questionId,
    answer: suggestion.answer,
    sources: suggestion.sources,
    suggestionId: suggestion.id
  })
  expect(idea.questions[0].answer).toBe('JSON')
  expect(idea.suggestions?.answers).toEqual([])
  expect(
    await ideas.request({
      action: 'confirmAnswer',
      ideaId: idea.id,
      questionId: suggestion.questionId,
      answer: 'XML',
      sources: suggestion.sources
    })
  ).toMatchObject({ ok: false })
  expect(idea.revisions).toEqual([])
})

test('extraction and answer confirmation reject agent-authored answer evidence', async () => {
  let idea = await prepareDraft('Agent answer')
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which format?',
    blocking: true
  })
  expect(
    await ideas.request({
      action: 'extract',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0]
    })
  ).toMatchObject({ ok: false })
  const reply = await conversations.request({
    action: 'read',
    conversationId: idea.conversationIds[0]
  })
  if (!reply.ok || !reply.conversation) throw new Error('Missing discussion')
  const turn = reply.conversation.turns[0]
  expect(
    await ideas.request({
      action: 'confirmAnswer',
      ideaId: idea.id,
      questionId: idea.questions[0].id,
      answer: 'Invented',
      sources: [
        {
          conversationId: reply.conversation.id,
          turnId: turn.id,
          messageId: turn.messages.find((message) => message.role === 'assistant')!.id
        }
      ]
    })
  ).toMatchObject({ ok: false })
  expect((await command({ action: 'state' })).questions[0].answer).toBeNull()
})

test('stale answers are refused when a question was answered or edited elsewhere', async () => {
  let idea = await command({
    action: 'create',
    title: 'Concurrent answers',
    objective: 'Prevent silent overwrites'
  })
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which storage?',
    blocking: true
  })
  const questionId = idea.questions[0].id
  idea = await command({
    action: 'answer',
    ideaId: idea.id,
    questionId,
    answer: 'SQLite',
    expectedAnswer: null
  })
  expect(idea.questions[0].answer).toBe('SQLite')
  expect(
    await ideas.request({
      action: 'answer',
      ideaId: idea.id,
      questionId,
      answer: 'JSON files',
      expectedAnswer: null
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('another window') })
  expect((await command({ action: 'state' })).questions[0].answer).toBe('SQLite')
  idea = await command({
    action: 'answer',
    ideaId: idea.id,
    questionId,
    answer: 'JSON files',
    expectedAnswer: 'SQLite'
  })
  expect(idea.questions[0].answer).toBe('JSON files')
  expect(
    await ideas.request({
      action: 'answer',
      ideaId: idea.id,
      questionId,
      answer: 'YAML',
      expectedAnswer: 'SQLite'
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('another window') })
  expect((await command({ action: 'state' })).questions[0].answer).toBe('JSON files')
})

test('dismissed suggested answers stay hidden without new evidence and return with new evidence', async () => {
  let idea = await prepareDraft()
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which format?',
    blocking: true
  })
  await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Use JSON'
  })
  await waitForTurn(idea.conversationIds[0])
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  const firstExtract = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  })
  if (!firstExtract.ok || !firstExtract.discussionSuggestions)
    throw new Error(JSON.stringify(firstExtract))
  const suggestion = firstExtract.discussionSuggestions.answers[0]
  expect(suggestion).toMatchObject({ questionId: idea.questions[0].id, answer: 'JSON' })

  idea = await command({
    action: 'dismissAnswer',
    ideaId: idea.id,
    questionId: suggestion.questionId,
    sources: suggestion.sources
  })
  expect(idea.questions[0].answer).toBeNull()
  expect(idea.dismissedAnswers).toEqual([
    { questionId: suggestion.questionId, sources: suggestion.sources }
  ])

  const secondExtract = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  })
  if (!secondExtract.ok || !secondExtract.discussionSuggestions)
    throw new Error(JSON.stringify(secondExtract))
  expect(secondExtract.discussionSuggestions.answers).toEqual([])

  await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Definitely JSON with schema'
  })
  await waitForTurn(idea.conversationIds[0])
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()

  const thirdExtract = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  })
  if (!thirdExtract.ok || !thirdExtract.discussionSuggestions)
    throw new Error(JSON.stringify(thirdExtract))
  expect(thirdExtract.discussionSuggestions.answers).toHaveLength(1)
  expect(thirdExtract.discussionSuggestions.answers[0].questionId).toBe(idea.questions[0].id)

  const edited = await command({
    action: 'answer',
    ideaId: idea.id,
    questionId: idea.questions[0].id,
    answer: 'JSON with schema',
    expectedAnswer: null,
    sources: thirdExtract.discussionSuggestions.answers[0].sources
  })
  expect(edited.questions[0].answer).toBe('JSON with schema')
  expect(edited.questions[0].answerSources).toEqual(
    thirdExtract.discussionSuggestions.answers[0].sources
  )
})

test('research chat names are unique within an Idea, including custom titles', async () => {
  let idea = await command({ action: 'create', objective: 'Explore local task storage' })
  expect(idea.title).toBe('Explore local task storage')
  idea = await command({ action: 'startDiscussion', ideaId: idea.id })
  idea = await command({ action: 'startDiscussion', ideaId: idea.id, title: 'Research chat 2' })
  idea = await command({ action: 'startDiscussion', ideaId: idea.id })
  idea = await command({ action: 'startDiscussion', ideaId: idea.id, title: 'Research chat 2' })
  const titles = await Promise.all(
    idea.conversationIds.slice(1).map(async (conversationId) => {
      const reply = await conversations.request({ action: 'read', conversationId })
      if (!reply.ok || !reply.conversation) throw new Error('Missing discussion')
      expect(reply.conversation.titleIsCustom).toBe(true)
      return reply.conversation.title
    })
  )
  expect(titles).toEqual([
    'Research chat 1',
    'Research chat 2',
    'Research chat 3',
    'Research chat 2 1'
  ])
})

test('fallback generation is cancellable, rejects concurrent generation, and preserves artifacts', async () => {
  let idea = await prepareDraft('Cancelled generation')
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: null,
    content: specification()
  })
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  let ready!: () => void
  const started = new Promise<void>((resolve) => {
    ready = resolve
  })
  const send = RuntimeConversation.prototype.send
  jest.spyOn(RuntimeConversation.prototype, 'send').mockImplementation(async function (...args) {
    await send.apply(this, args)
    if (args[0].prompt.startsWith('Draft an Idea specification')) ready()
  })
  const before = await persistence.load()
  const request = {
    action: 'generateSpecification' as const,
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    baseRevisionId: idea.revisions[0].id
  }
  const pending = ideas.request(request)
  await started
  expect(
    await ideas.request({
      action: 'extract',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0]
    })
  ).toMatchObject({ ok: true })
  expect(await ideas.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('already active')
  })
  expect(await ideas.request({ action: 'cancelGeneration', ideaId: idea.id })).toMatchObject({
    ok: true
  })
  expect(await pending).toMatchObject({ ok: false, error: expect.stringContaining('cancelled') })
  const after = await persistence.load()
  if (!before.ok || !after.ok) throw new Error('State unavailable')
  expect(after.value).toEqual({
    ...before.value,
    ideas: before.value.ideas.map((record) =>
      record.id === idea.id ? { ...record, suggestions: expect.any(Object) } : record
    )
  })
})

test('incremental extraction sends only new messages as new material, preserves earlier model provenance, and keeps results on failure', async () => {
  runtime = startFakeCodex('ideas', directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence,
    targets: () => [
      {
        providerId: 'codex',
        modelId: 'model-a',
        name: 'Model A',
        efforts: null,
        defaultEffort: null
      },
      {
        providerId: 'codex',
        modelId: 'model-b',
        name: 'Model B',
        efforts: null,
        defaultEffort: null
      }
    ],
    defaultTarget: () => ({ providerId: 'codex', modelId: 'model-a', effort: null })
  })
  ideas = new IdeaService(persistence, projects, conversations)
  let idea = await command({
    action: 'create',
    title: 'Incremental store',
    objective: 'Keep results'
  })
  const conversationId = idea.conversationIds[0]
  await conversations.request({ action: 'send', conversationId, prompt: 'First decision' })
  await waitForTurn(conversationId)
  await conversations.context.sessions.get(conversationId)?.flush()

  const prompts: string[] = []
  const send = RuntimeConversation.prototype.send
  jest.spyOn(RuntimeConversation.prototype, 'send').mockImplementation(async function (...args) {
    if (args[0].prompt.startsWith('Extract Idea discoveries')) prompts.push(args[0].prompt)
    return send.apply(this, args)
  })

  const first = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId,
    target: { providerId: 'codex', modelId: 'model-a', effort: null }
  })
  if (!first.ok || !first.discussionSuggestions) throw new Error(JSON.stringify(first))
  expect(first.discussionSuggestions.analyzedMessageIds).toHaveLength(2)
  const firstFinding = first.discussionSuggestions.findings[0]
  expect(firstFinding).toMatchObject({
    text: 'First decision',
    providerId: 'codex',
    modelId: 'model-a'
  })

  // Saving suggestions does not change updatedAt or invalidate a saved revision or running generation.
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: null,
    content: specification()
  })
  const updatedBeforeExtract = idea.updatedAt

  // Add four more exchanges (8 new messages).
  for (const label of ['Second', 'Third', 'Fourth', 'Fifth']) {
    await conversations.request({ action: 'send', conversationId, prompt: `${label} decision` })
    await waitForTurn(conversationId)
  }
  await conversations.context.sessions.get(conversationId)?.flush()

  // Simulate a failed extraction: all earlier suggestions and analyzedMessageIds stay intact.
  const extractSpy = jest
    .spyOn(ideas.generation, 'extractDiscussion')
    .mockRejectedValueOnce(new Error('Provider interrupted'))
  const failed = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId,
    target: { providerId: 'codex', modelId: 'model-b', effort: null }
  })
  expect(failed).toMatchObject({ ok: false })
  extractSpy.mockRestore()
  const afterFailure = (await savedIdeas())[0]
  expect(afterFailure.suggestions).toEqual(first.discussionSuggestions)
  expect(afterFailure.suggestions?.analyzedMessageIds).toHaveLength(2)

  // Retry incremental extraction with model-b: only the 8 new messages are non-contextOnly.
  prompts.length = 0
  const second = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId,
    target: { providerId: 'codex', modelId: 'model-b', effort: null }
  })
  if (!second.ok || !second.discussionSuggestions) throw new Error(JSON.stringify(second))
  expect(prompts).toHaveLength(1)
  const incrementalContext = JSON.parse(prompts[0].split('\nContext:\n')[1]) as {
    messages: Array<{ text: string; contextOnly?: boolean }>
  }
  expect(incrementalContext.messages.filter((message) => !message.contextOnly)).toHaveLength(8)
  expect(incrementalContext.messages.filter((message) => message.contextOnly)).toHaveLength(2)
  expect(second.discussionSuggestions.analyzedMessageIds).toHaveLength(10)
  expect(second.discussionSuggestions.providerId).toBe('codex')
  expect(second.discussionSuggestions.modelId).toBe('model-b')
  // Old finding stays with its original ID and model-a provenance; new finding has model-b.
  expect(second.discussionSuggestions.findings[0]).toEqual(firstFinding)
  expect(second.discussionSuggestions.findings[1]).toMatchObject({
    text: 'Fifth decision',
    providerId: 'codex',
    modelId: 'model-b'
  })
  const afterSecond = (await savedIdeas())[0]
  expect(afterSecond.updatedAt).toBe(updatedBeforeExtract)
  // Saved revision is still reviewable because saving suggestions did not mutate Idea content.
  expect(
    await ideas.request({
      action: 'reviewSpecification',
      ideaId: idea.id,
      revisionId: idea.revisions[0].id
    })
  ).toMatchObject({ ok: true })

  // Keep the first finding with edited text, then run full reanalysis: settled item does not return.
  await command({
    action: 'propose',
    ideaId: idea.id,
    text: 'First decision (edited)',
    sources: firstFinding.sources,
    suggestionId: firstFinding.id
  })
  prompts.length = 0
  const full = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId,
    mode: 'full',
    target: { providerId: 'codex', modelId: 'model-b', effort: null }
  })
  if (!full.ok || !full.discussionSuggestions) throw new Error(JSON.stringify(full))
  const fullContext = JSON.parse(prompts[0].split('\nContext:\n')[1]) as {
    messages: Array<{ contextOnly?: boolean }>
  }
  expect(fullContext.messages).toHaveLength(10)
  expect(fullContext.messages.every((message) => !message.contextOnly)).toBe(true)
  expect(full.discussionSuggestions.findings.some((item) => item.id === firstFinding.id)).toBe(
    false
  )

  // Archived Ideas can still be read with their saved suggestions, but cannot be extracted.
  const archived = await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(archived.suggestions?.findings).toHaveLength(full.discussionSuggestions.findings.length)
  expect(await ideas.request({ action: 'extract', ideaId: idea.id, conversationId })).toMatchObject(
    { ok: false }
  )
})

test.each(['Valid breakdown', 'Cyclic breakdown'])(
  'runtime breakdown validates reviewed requirements and code blockers: %s',
  async (title) => {
    let idea = await prepareDraft(title)
    idea = await command({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: null,
      content: specification()
    })
    const revisionId = idea.revisions[0].id
    expect(
      await ideas.request({
        action: 'generateBreakdown',
        ideaId: idea.id,
        conversationId: idea.conversationIds[0],
        revisionId,
        baseBreakdownId: null
      })
    ).toMatchObject({ ok: false, error: expect.stringContaining('Review') })
    idea = await command({ action: 'reviewSpecification', ideaId: idea.id, revisionId })
    const before = await persistence.load()
    const generated = await ideas.request({
      action: 'generateBreakdown',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0],
      revisionId,
      baseBreakdownId: null
    })
    if (title === 'Cyclic breakdown') {
      expect(generated).toMatchObject({ ok: false, error: expect.stringContaining('itself') })
      expect(await persistence.load()).toEqual(before)
    } else {
      expect(generated).toEqual({ ok: true })
      expect(await ideas.request({ action: 'state' })).toMatchObject({
        ok: true,
        ideas: [
          {
            breakdowns: [
              {
                content: {
                  tickets: [
                    { requirementIds: [idea.revisions[0].content.requirements[0].id], blockers: [] }
                  ]
                }
              }
            ]
          }
        ]
      })
    }
  }
)

test('a repeated ID creates one Idea and retries opening its first discussion without duplicates', async () => {
  const repeatedId = randomUUID()
  const first = await ideas.request({
    action: 'create',
    id: repeatedId,
    objective: 'Compare provider usage'
  })
  expect(first).toEqual({ ok: true, ideaId: repeatedId })
  const second = await ideas.request({
    action: 'create',
    id: repeatedId,
    objective: 'Compare provider usage'
  })
  expect(second).toEqual({ ok: true, ideaId: repeatedId })
  const afterRepeat = await persistence.load()
  expect(afterRepeat.ok && afterRepeat.value.ideas).toHaveLength(1)
  expect(afterRepeat.ok && afterRepeat.value.conversations).toHaveLength(1)

  const recoveredId = randomUUID()
  const openSpy = jest.spyOn(conversations, 'open')
  openSpy.mockRejectedValueOnce(new Error('Discussion open failed'))
  const failed = await ideas.request({
    action: 'create',
    id: recoveredId,
    objective: 'Recover discussion opening'
  })
  expect(failed).toMatchObject({ ok: false })
  const retried = await ideas.request({
    action: 'create',
    id: recoveredId,
    objective: 'Recover discussion opening'
  })
  expect(retried).toEqual({ ok: true, ideaId: recoveredId })
  const afterRecover = await persistence.load()
  if (!afterRecover.ok) throw new Error(afterRecover.error.message)
  expect(afterRecover.value.ideas).toHaveLength(2)
  expect(afterRecover.value.conversations).toHaveLength(2)
  const recovered = afterRecover.value.ideas.find((idea) => idea.id === recoveredId)!
  expect(
    await conversations.request({ action: 'read', conversationId: recovered.conversationIds[0] })
  ).toMatchObject({ ok: true, conversation: { id: recovered.conversationIds[0] } })
})

test('creating an Idea for an unavailable Project reports projectUnavailable without saving', async () => {
  const repoDir = join(directory, 'payments-repo')
  await mkdir(repoDir)
  await promisify(execFile)('git', ['init', repoDir], { windowsHide: true })
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => {
      throw new Error('No runtime needed for creation.')
    },
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
  const created = await projects.request({
    action: 'create',
    name: 'Payments',
    description: '',
    color: 'theme',
    repositoryLocation: repoDir
  })
  if (!created.ok) throw new Error(created.error)
  await rm(repoDir, { recursive: true, force: true })

  const reply = await ideas.request({
    action: 'create',
    id: randomUUID(),
    objective: 'Investigate billing retries',
    projectId: created.project.id
  })
  expect(reply).toMatchObject({ ok: false, projectUnavailable: true })
  expect(await savedIdeas()).toHaveLength(0)
})

test('requirement and criterion numbers are monotonic per Idea, unique under concurrency, and never reused after removal', async () => {
  const firstIdea = await command({
    action: 'create',
    title: 'First numbered Idea',
    objective: 'Track stable numbers'
  })
  const secondCreated = await ideas.request({
    action: 'create',
    title: 'Second numbered Idea',
    objective: 'Independent counters'
  })
  if (!secondCreated.ok) throw new Error(secondCreated.error)

  const [a, b, c] = await Promise.all([
    ideas.request({
      action: 'allocateSpecificationIds',
      ideaId: firstIdea.id,
      requirements: 1,
      criteria: 1
    }),
    ideas.request({
      action: 'allocateSpecificationIds',
      ideaId: firstIdea.id,
      requirements: 1,
      criteria: 1
    }),
    ideas.request({
      action: 'allocateSpecificationIds',
      ideaId: firstIdea.id,
      requirements: 1,
      criteria: 1
    })
  ])
  if (!a.ok || !b.ok || !c.ok) throw new Error('Allocation failed')
  const reqs = [a.requirements[0], b.requirements[0], c.requirements[0]]
  const crits = [a.criteria[0], b.criteria[0], c.criteria[0]]
  expect(reqs.map((r) => r.number)).toEqual([1, 2, 3])
  expect(new Set(reqs.map((r) => r.id)).size).toBe(3)
  expect(crits.map((item) => item.number)).toEqual([1, 2, 3])

  const otherAllocated = await ideas.request({
    action: 'allocateSpecificationIds',
    ideaId: secondCreated.ideaId,
    requirements: 1,
    criteria: 1
  })
  expect(otherAllocated).toMatchObject({
    ok: true,
    requirements: [{ number: 1 }],
    criteria: [{ number: 1 }]
  })

  const baseContent: SpecificationContent = {
    problem: 'Numbering problem',
    intendedBehavior: 'Stable numbering',
    constraints: '',
    nonGoals: '',
    decisionIds: [],
    sources: [],
    requirements: reqs.map((req, index) => ({
      ...req,
      text: `Requirement ${req.number}`,
      acceptanceCriteria: [
        { ...crits[index], text: `Given ${req.number}\nWhen checked\nThen kept`, sources: [] }
      ],
      sources: [],
      decisionIds: [],
      questionIds: []
    }))
  }
  let idea = await command({
    action: 'saveSpecification',
    ideaId: firstIdea.id,
    baseRevisionId: null,
    content: baseContent
  })

  const fourth = await ideas.request({
    action: 'allocateSpecificationIds',
    ideaId: firstIdea.id,
    requirements: 1,
    criteria: 1
  })
  if (!fourth.ok) throw new Error(fourth.error)
  expect(fourth.requirements[0].number).toBe(4)
  expect(fourth.criteria[0].number).toBe(4)

  // Remove R-002 and add R-004 -> list has R-001, R-003, R-004
  idea = await command({
    action: 'saveSpecification',
    ideaId: firstIdea.id,
    baseRevisionId: idea.revisions[0].id,
    content: {
      ...baseContent,
      requirements: [
        baseContent.requirements[0],
        baseContent.requirements[2],
        {
          ...fourth.requirements[0],
          text: 'Requirement 4',
          acceptanceCriteria: [{ ...fourth.criteria[0], text: 'Criterion 4', sources: [] }],
          sources: [],
          decisionIds: [],
          questionIds: []
        }
      ]
    }
  })
  expect(idea.revisions[1].content.requirements.map((r) => r.number)).toEqual([1, 3, 4])

  // Cannot reuse removed R-002 with a new ID or renumber R-003
  expect(
    await ideas.request({
      action: 'saveSpecification',
      ideaId: firstIdea.id,
      baseRevisionId: idea.revisions[1].id,
      content: {
        ...idea.revisions[1].content,
        requirements: [
          ...idea.revisions[1].content.requirements,
          {
            id: randomUUID(),
            number: 2,
            text: 'Reused number',
            acceptanceCriteria: [{ id: randomUUID(), number: 5, text: 'New AC', sources: [] }],
            sources: [],
            decisionIds: [],
            questionIds: []
          }
        ]
      }
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('cannot be reused') })

  expect(
    await ideas.request({
      action: 'saveSpecification',
      ideaId: firstIdea.id,
      baseRevisionId: idea.revisions[1].id,
      content: {
        ...idea.revisions[1].content,
        requirements: idea.revisions[1].content.requirements.map((req, index) =>
          index === 1 ? { ...req, number: 5 } : req
        )
      }
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('cannot change') })
})

test('requirement decision and question links and multiline criteria survive revision save and restart', async () => {
  runtime = startFakeCodex('ideas', directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
  let idea = await command({
    action: 'create',
    title: 'Linked requirements',
    objective: 'Persist links and multiline criteria'
  })
  const conversationId = idea.conversationIds[0]
  await conversations.request({ action: 'send', conversationId, prompt: 'Keep links' })
  await waitForTurn(conversationId)
  const read = await conversations.request({ action: 'read', conversationId })
  if (!read.ok || !read.conversation) throw new Error('Missing discussion')
  const turn = read.conversation.turns[0]
  const source = { conversationId, turnId: turn.id, messageId: turn.messages[0].id }
  idea = await command({
    action: 'propose',
    ideaId: idea.id,
    text: 'Use strict validation',
    sources: [source]
  })
  const findingId = idea.findings[0].id
  idea = await command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which schema?',
    blocking: false
  })
  const questionId = idea.questions[0].id
  const multiline =
    'Given a saved specification\nWhen the application restarts\nThen all 3 lines stay'

  const draft = (decisionIds: string[], questionIds: string[]): SpecificationContent => ({
    problem: 'Need traceability',
    intendedBehavior: 'Link decisions and questions',
    constraints: '',
    nonGoals: '',
    decisionIds,
    sources: [],
    requirements: [
      {
        id: randomUUID(),
        number: 1,
        text: 'Trace links',
        acceptanceCriteria: [{ id: randomUUID(), number: 1, text: multiline, sources: [source] }],
        sources: [],
        decisionIds,
        questionIds
      }
    ]
  })

  // Unadopted finding is rejected
  expect(
    await ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: null,
      content: draft([findingId], [questionId])
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('human-adopted') })

  // Unknown question is rejected
  expect(
    await ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: null,
      content: draft([], [randomUUID()])
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('questions of this Idea') })

  idea = await command({
    action: 'decide',
    ideaId: idea.id,
    findingId,
    status: 'adopted'
  })
  const content = draft([findingId], [questionId])
  idea = await command({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: null,
    content
  })

  const restored = new IdeaService(
    new PersistenceService(directory),
    new ProjectService(persistence),
    conversations
  )
  const state = await restored.request({ action: 'state' })
  expect(state).toMatchObject({
    ok: true,
    ideas: [
      {
        revisions: [
          {
            content: {
              requirements: [
                {
                  id: content.requirements[0].id,
                  number: 1,
                  decisionIds: [findingId],
                  questionIds: [questionId],
                  acceptanceCriteria: [
                    {
                      id: content.requirements[0].acceptanceCriteria[0].id,
                      number: 1,
                      text: multiline,
                      sources: [source]
                    }
                  ]
                }
              ]
            }
          }
        ]
      }
    ]
  })
})

test.each(['Duplicate requirement', 'Duplicate criterion'])(
  'regeneration rejects reusing an existing ID more than once: %s',
  async (title) => {
    let idea = await prepareDraft(title)
    const initial = await ideas.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: null,
      content: specification()
    })
    if (!initial.ok) throw new Error(initial.error)
    idea = (await savedIdeas())[0]
    expect(
      await ideas.request({
        action: 'generateSpecification',
        ideaId: idea.id,
        conversationId: idea.conversationIds[0],
        baseRevisionId: idea.revisions[0].id
      })
    ).toMatchObject({ ok: false, error: expect.stringContaining('invalid') })
  }
)

test('a draft uses the selected discussions and names them, also if the selection changes meanwhile', async () => {
  let idea = await prepareDraft()
  const ideaId = idea.id
  const [main] = idea.conversationIds
  idea = await command({ action: 'startDiscussion', ideaId, title: 'Future' })
  const future = idea.conversationIds[1]
  await discuss(future, 'Live monitoring')
  const counts = async (): Promise<number[]> => {
    const reply = await ideas.request({ action: 'specificationSources', ideaId })
    if (!reply.ok) throw new Error(reply.error)
    return [reply.specificationSources.contributing.length, reply.specificationSources.messages]
  }
  expect(await counts()).toEqual([2, 4])
  await command({ action: 'setSourceIncluded', ideaId, conversationId: future, included: false })
  expect(await counts()).toEqual([1, 2])

  const draft = ideas.generation.draftSpecification.bind(ideas.generation)
  jest.spyOn(ideas.generation, 'draftSpecification').mockImplementationOnce(async (...input) => {
    await command({ action: 'setSourceIncluded', ideaId, conversationId: future, included: true })
    return draft(...input)
  })
  const reply = await ideas.request({
    action: 'generateSpecification',
    ideaId,
    conversationId: future,
    baseRevisionId: null
  })
  if (!reply.ok) throw new Error(reply.error)
  expect(reply.generatedContent.intendedBehavior).toBe('Use indigo for primary actions')
  expect(await counts()).toEqual([2, 4])
  expect(reply.sourceConversationIds).toEqual([main])

  const foreign = await ideas.request({
    action: 'saveSpecification',
    ideaId,
    baseRevisionId: null,
    content: reply.generatedContent,
    sourceConversationIds: [randomUUID()]
  })
  expect(foreign).toMatchObject({ ok: false, error: expect.stringContaining('its Idea') })
  idea = await command({
    action: 'saveSpecification',
    ideaId,
    baseRevisionId: null,
    content: reply.generatedContent,
    sourceConversationIds: reply.sourceConversationIds
  })
  expect(idea.revisions[0].sourceConversationIds).toEqual([main])
})

/** Connects the fake Codex, whose answers repeat what it received. */
function connectCodex(): ProjectService {
  runtime = startFakeCodex('ideas', directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
  return projects
}

interface ReceivedTurn {
  cwd: string
  instructions: string
  prompt: string
}

async function discuss(conversationId: string, prompt: string): Promise<ReceivedTurn> {
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt,
      permission: 'allowAll'
    })
  ).toMatchObject({ ok: true })
  const received = JSON.parse(await waitForTurn(conversationId))
  // A reply is still saved after it ends, which refuses messages that were built from it.
  await conversations.settled(conversationId)
  return received
}

async function savedDiscussion(conversationId: string): Promise<Conversation> {
  const reply = await conversations.request({ action: 'read', conversationId })
  if (!reply.ok || !reply.conversation) throw new Error('Discussion was not found.')
  return reply.conversation
}

/** An Idea whose main discussion proposed SQLite, with a decision, a rejection and a question. */
async function storageIdea(): Promise<Idea> {
  const idea = await command({ action: 'create', title: 'Storage', objective: 'Keep user notes' })
  const [main] = idea.conversationIds
  await discuss(main, 'I propose SQLite')
  const turn = (await savedDiscussion(main)).turns[0]
  const sources = [{ conversationId: main, turnId: turn.id, messageId: turn.messages[0].id }]
  for (const [text, status] of [
    ['Notes stay on the device', 'adopted'],
    ['Cloud storage', 'rejected'],
    ['SQLite is fastest', 'proposed']
  ] as const) {
    const { findings } = await command({ action: 'propose', ideaId: idea.id, text, sources })
    if (status !== 'proposed')
      await command({
        action: 'decide',
        ideaId: idea.id,
        findingId: findings.at(-1)!.id,
        status
      })
  }
  return command({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'How large can notes get?',
    blocking: true
  })
}

async function startDiscussion(
  ideaId: string,
  options: Partial<Extract<IdeaRequest, { action: 'startDiscussion' }>> = {}
): Promise<string> {
  const reply = await ideas.request({ action: 'startDiscussion', ideaId, ...options })
  if (!reply.ok) throw new Error(reply.error)
  return reply.conversationId
}

test('an independent assessment receives the objective and nothing that other discussions produced', async () => {
  connectCodex()
  const idea = await storageIdea()
  const id = await startDiscussion(idea.id, { context: { mode: 'independent', project: true } })

  const { instructions, prompt } = await discuss(id, 'Assess storage')

  expect(prompt).toBe('Assess storage')
  expect(instructions).toContain('Keep user notes')
  expect(instructions).not.toMatch(/SQLite|Cloud storage|on the device|How large/)
  expect(instructions).not.toContain(idea.conversationIds[0])
  expect((await savedDiscussion(id)).title).toBe('Independent assessment')
})

test('Decisions only holds the adopted decision, no other message, and the questions if wanted', async () => {
  connectCodex()
  const idea = await storageIdea()
  const received = async (questions: boolean): Promise<string> => {
    const context = { mode: 'decisionsOnly', project: true, questions } as const
    return (await discuss(await startDiscussion(idea.id, { context }), 'Plan storage')).instructions
  }

  const [decisions, withQuestions] = [await received(false), await received(true)]

  for (const instructions of [decisions, withQuestions]) {
    expect(instructions).toContain('Notes stay on the device')
    expect(instructions).not.toMatch(/SQLite|Cloud storage/)
    expect(instructions).not.toContain(idea.conversationIds[0])
  }
  expect(decisions).not.toContain('How large can notes get?')
  expect(withQuestions).toContain('How large can notes get?')
})

test.each([
  ['leaves out its messages', false],
  ['keeps its messages if the user includes them', true]
])('a narrower context starts a new provider session and %s', async (_, keepMessages) => {
  connectCodex()
  const idea = await storageIdea()
  const [main] = idea.conversationIds
  const other = await startDiscussion(idea.id)
  expect((await discuss(other, 'Compare DuckDB')).instructions).toContain('SQLite')
  const before = (await savedDiscussion(other)).provider.threadId

  await command({
    action: 'changeContext',
    ideaId: idea.id,
    conversationId: other,
    context: { mode: 'independent', project: true },
    keepMessages
  })
  const { instructions, prompt } = await discuss(other, 'Assess storage')

  const changed = await savedDiscussion(other)
  expect(changed.provider.threadId).not.toBe(before)
  expect(instructions).not.toMatch(/SQLite|DuckDB/)
  expect(prompt.includes('Compare DuckDB')).toBe(keepMessages)
  expect(changed.turns.map((turn) => turn.prompt)).toEqual(['Compare DuckDB', 'Assess storage'])
  // What one discussion leaves out is still part of the shared context of the others.
  expect((await discuss(main, 'Summarize')).instructions).toContain('Compare DuckDB')
  const saved = await persistence.load()
  expect(
    saved.ok && saved.value?.conversations.find(({ id }) => id === other)?.discussionContext
  ).toEqual({ mode: 'independent', project: true })
})

test('a wider context keeps the provider session and adds what was left out', async () => {
  connectCodex()
  const idea = await storageIdea()
  const id = await startDiscussion(idea.id, { context: { mode: 'independent', project: true } })
  await discuss(id, 'Assess storage')
  const before = (await savedDiscussion(id)).provider.threadId

  await command({
    action: 'changeContext',
    ideaId: idea.id,
    conversationId: id,
    context: { mode: 'shared', project: true },
    keepMessages: false
  })

  expect((await discuss(id, 'Compare')).instructions).toContain('I propose SQLite')
  expect((await savedDiscussion(id)).provider.threadId).toBe(before)
})

test('the context of an unknown discussion or an archived Idea cannot change', async () => {
  const idea = await command({ action: 'create', objective: 'Keep user notes' })
  const change = {
    action: 'changeContext',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    context: { mode: 'independent', project: true },
    keepMessages: false
  } as const
  expect(await ideas.request({ ...change, conversationId: randomUUID() })).toMatchObject({
    ok: false
  })
  await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(await ideas.request(change)).toMatchObject({
    ok: false,
    error: expect.stringContaining('Reopen')
  })
})

test('a discussion reads the attached Project only while it is selected', async () => {
  const projects = connectCodex()
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!project.ok) throw new Error(project.error)
  const idea = await command({
    action: 'create',
    objective: 'Keep user notes',
    projectId: project.project.id
  })
  const id = await startDiscussion(idea.id, { context: { mode: 'independent', project: true } })
  const select = (selected: boolean): Promise<Idea> =>
    command({
      action: 'changeContext',
      ideaId: idea.id,
      conversationId: id,
      context: { mode: 'independent', project: selected },
      keepMessages: true
    })

  expect((await discuss(id, 'With the repository')).cwd).toBe(directory)
  await select(false)
  expect((await discuss(id, 'Without it')).cwd).toBe(join(directory, 'advisory', idea.id))
  await select(true)
  const again = await discuss(id, 'With it again')
  expect(again.cwd).toBe(directory)
  expect(again.prompt).toContain('Without it')
  expect(
    (await savedDiscussion(id)).turns.map(({ researchBaseline }) => researchBaseline !== null)
  ).toEqual([true, false, true])
})

test.each<DiscussionContext>([
  { mode: 'shared', project: true },
  { mode: 'decisionsOnly', project: true, questions: true },
  { mode: 'independent', project: true }
])('a write attempt is declined in the $mode context', async (context) => {
  connectCodex()
  const idea = await command({ action: 'create', objective: 'Keep user notes' })
  const id = await startDiscussion(idea.id, { context })

  await discuss(id, 'WRITE_ATTEMPT')

  const [turn] = (await savedDiscussion(id)).turns
  expect(turn.permission).toBe('restricted')
  expect(turn.activities).toEqual([
    expect.objectContaining({ type: 'permission', status: 'declined' })
  ])
})
