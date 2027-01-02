import { mkdtemp, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import type { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { createConversationService } from '../../support/conversationService.ts'
import { generateBreakdown } from '../../../src/main/ideas/generateBreakdown.ts'
import * as generation from '../../../src/main/ideas/generateIdeaContent.ts'
import { IdeaService } from '../../../src/main/ideas/IdeaService.ts'
import { emptySkillMethod } from '../../../src/shared/skillMethods.ts'
import type { Idea, IdeaReply, IdeaRequest } from '../../../src/shared/ideas/ideas.ts'
import type { BreakdownContent } from '../../../src/shared/ideas/ideaDelivery.ts'

let directory: string
let persistence: PersistenceService
let ideas: IdeaService
let conversations: ConversationService
const projectId = randomUUID()
const methods = {
  planning: emptySkillMethod('planning'),
  implementation: emptySkillMethod('implementation')
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-delivery-'))
  persistence = new PersistenceService(directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => {
      throw Error('No runtime expected')
    },
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: [
        {
          id: projectId,
          name: 'Project',
          description: '',
          color: 'theme',
          repositoryLocation: directory,
          checks: [],
          commitInstructions: ''
        }
      ]
    }
  }))
})
afterEach(async () => {
  jest.restoreAllMocks()
  await conversations.flush()
  await rm(directory, { recursive: true, force: true })
})

async function request(input: IdeaRequest): Promise<Idea> {
  const reply = await ideas.request(input)
  if (!reply.ok) throw Error(reply.error)
  return (await state()).ideas[0]
}
async function reviewedIdea(): Promise<Idea> {
  let idea = await request({
    action: 'create',
    title: 'Deliver slices',
    objective: 'An end to end feature'
  })
  await persistence.update((state) => ({
    ok: true,
    value: { ...state, ideas: state.ideas.map((i) => ({ ...i, projectId })) }
  }))
  idea = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: null,
    content: {
      problem: 'Need a capability',
      intendedBehavior: 'Deliver it',
      constraints: 'Keep evidence',
      nonGoals: 'No scheduler',
      requirements: [
        {
          id: randomUUID(),
          number: 1,
          text: 'A working behavior',
          acceptanceCriteria: [{ id: randomUUID(), number: 1, text: 'Verify it', sources: [] }],
          sources: [],
          decisionIds: [],
          questionIds: []
        }
      ],
      decisionIds: [],
      sources: []
    }
  })
  return request({
    action: 'reviewSpecification',
    ideaId: idea.id,
    revisionId: idea.revisions[0].id
  })
}
function breakdown(idea: Idea): BreakdownContent {
  return {
    tickets: [
      {
        id: randomUUID(),
        title: 'First slice',
        objective: 'Deliver the first behavior',
        exclusions: 'No second feature',
        acceptanceCriteria: ['It works'],
        requirementIds: idea.revisions.at(-1)!.content.requirements.map((r) => r.id),
        decisionIds: [],
        blockers: []
      }
    ],
    deferrals: []
  }
}
async function savedBreakdown(idea: Idea): Promise<Idea> {
  return request({
    action: 'saveBreakdown',
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id,
    baseBreakdownId: idea.breakdowns?.at(-1)?.id ?? null,
    content: breakdown(idea)
  })
}
async function state(): Promise<
  import('../../../src/main/persistence/PersistenceService.ts').PersistedAppState
> {
  const result = await persistence.load()
  if (!result.ok) throw Error(result.error.message)
  return result.value
}
async function createBatch(idea: Idea): Promise<IdeaReply> {
  return ideas.request({
    action: 'createBatch',
    ideaId: idea.id,
    breakdownId: idea.breakdowns!.at(-1)!.id,
    conversationId: idea.conversationIds[0]
  })
}

test('separate exact revision reviews precede one atomic repeat-safe batch and retain discovery ownership after restart', async () => {
  let idea = await savedBreakdown(await reviewedIdea())
  expect(await createBatch(idea)).toMatchObject({ ok: false })
  idea = await request({
    action: 'reviewBreakdown',
    ideaId: idea.id,
    breakdownId: idea.breakdowns![0].id
  })
  jest.spyOn(conversations.ideaAgents, 'captureExecutionMethods').mockResolvedValue(methods)
  const replies = await Promise.all([createBatch(idea), createBatch(idea), createBatch(idea)])
  expect(replies.every((r) => r.ok)).toBe(true)
  const persisted = await state()
  expect(persisted.workItems).toHaveLength(1)
  expect(persisted.workItems[0]).toMatchObject({
    workspace: null,
    implementationRuns: [],
    executionInput: {
      ideaId: idea.id,
      specificationRevisionId: idea.revisions[0].id,
      methods,
      ticket: { id: idea.breakdowns![0].content.tickets[0].id }
    }
  })
  expect(persisted.workItems[0].timeline.map((e) => e.type)).toEqual(['work_item_created'])
  expect(persisted.workItems[0].sourceSpecification).toBeUndefined()
  expect(
    persisted.conversations.find((c) => c.id === idea.conversationIds[0])?.workItemId
  ).toBeNull()
  const restored = new IdeaService(
    new PersistenceService(directory),
    new ProjectService(persistence),
    conversations
  )
  expect(
    await restored.request({
      action: 'createBatch',
      ideaId: idea.id,
      breakdownId: idea.breakdowns![0].id,
      conversationId: idea.conversationIds[0]
    })
  ).toMatchObject({ ok: true })
  expect((await state()).workItems).toHaveLength(1)
})

test('creating Work Items keeps a specification draft that was saved in the meantime', async () => {
  let idea = await savedBreakdown(await reviewedIdea())
  idea = await request({
    action: 'reviewBreakdown',
    ideaId: idea.id,
    breakdownId: idea.breakdowns![0].id
  })
  const { content } = idea.revisions[0]
  jest.spyOn(conversations.ideaAgents, 'captureExecutionMethods').mockImplementation(async () => {
    await persistence.update((s) => ({
      ok: true,
      value: { ...s, ideas: s.ideas.map((i) => ({ ...i, generatedSpecification: { content } })) }
    }))
    return methods
  })
  expect(await createBatch(idea)).toMatchObject({ ok: true })
  const saved = (await state()).ideas.find(({ id }) => id === idea.id)
  expect(saved?.generatedSpecification?.content).toEqual(content)
  expect(saved?.breakdowns?.[0].batch).toHaveLength(1)
})

test('stale reviews, invalid graphs, uncovered scope, and incompatible attachment cannot create work', async () => {
  let idea = await reviewedIdea()
  const invalid = breakdown(idea)
  invalid.tickets[0].blockers = [{ ticketId: invalid.tickets[0].id, kind: 'code' }]
  expect(
    await ideas.request({
      action: 'saveBreakdown',
      ideaId: idea.id,
      revisionId: idea.revisions[0].id,
      baseBreakdownId: null,
      content: invalid
    })
  ).toMatchObject({ ok: false, error: expect.stringMatching(/itself|cycle/) })
  const content = breakdown(idea)
  const missingId = randomUUID()
  idea = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: idea.revisions[0].id,
    content: {
      ...idea.revisions[0].content,
      requirements: [
        ...idea.revisions[0].content.requirements,
        {
          id: missingId,
          number: 2,
          text: 'Another behavior',
          acceptanceCriteria: [{ id: randomUUID(), number: 2, text: 'Verify it too', sources: [] }],
          sources: [],
          decisionIds: [],
          questionIds: []
        }
      ]
    }
  })
  expect(
    await ideas.request({
      action: 'reviewSpecification',
      ideaId: idea.id,
      revisionId: idea.revisions[0].id
    })
  ).toMatchObject({ ok: false })
  idea = await request({
    action: 'reviewSpecification',
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id
  })
  idea = await request({
    action: 'saveBreakdown',
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id,
    baseBreakdownId: null,
    content
  })
  expect(
    await ideas.request({
      action: 'reviewBreakdown',
      ideaId: idea.id,
      breakdownId: idea.breakdowns![0].id
    })
  ).toMatchObject({ ok: false, error: expect.stringMatching(/coverage/) })
  content.deferrals = [{ requirementId: missingId, kind: 'gap', reason: 'Need a decision' }]
  idea = await request({
    action: 'saveBreakdown',
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id,
    baseBreakdownId: idea.breakdowns![0].id,
    content
  })
  expect(
    await ideas.request({
      action: 'reviewBreakdown',
      ideaId: idea.id,
      breakdownId: idea.breakdowns!.at(-1)!.id
    })
  ).toMatchObject({ ok: false, error: expect.stringMatching(/gaps/) })
  content.deferrals[0].kind = 'deferred'
  idea = await request({
    action: 'saveBreakdown',
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id,
    baseBreakdownId: idea.breakdowns!.at(-1)!.id,
    content
  })
  expect(
    await ideas.request({
      action: 'reviewBreakdown',
      ideaId: idea.id,
      breakdownId: idea.breakdowns![0].id
    })
  ).toMatchObject({ ok: false, error: expect.stringMatching(/changed/) })
  idea = await request({
    action: 'reviewBreakdown',
    ideaId: idea.id,
    breakdownId: idea.breakdowns!.at(-1)!.id
  })
  await persistence.update((s) => ({
    ok: true,
    value: { ...s, ideas: s.ideas.map((i) => ({ ...i, projectId: null })) }
  }))
  expect(await createBatch(idea)).toMatchObject({
    ok: false,
    error: expect.stringMatching(/Attach/)
  })
  expect((await state()).workItems).toEqual([])
})

test('generated invalid or stale proposals preserve the previous durable artifact and approval', async () => {
  let idea = await savedBreakdown(await reviewedIdea())
  const previous = structuredClone(idea)
  const generated = breakdown(idea)
  generated.tickets[0].requirementIds = [randomUUID()]
  jest.spyOn(ideas.generation, 'draftBreakdown').mockResolvedValue({ content: generated })
  const command = {
    action: 'generateBreakdown' as const,
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    revisionId: idea.revisions[0].id,
    baseBreakdownId: idea.breakdowns![0].id
  }
  expect(await ideas.request(command)).toMatchObject({ ok: false })
  expect((await state()).ideas[0]).toEqual(previous)
  let resolve!: (value: { content: BreakdownContent }) => void
  let started!: () => void
  const ready = new Promise<void>((r) => {
    started = r
  })
  jest.spyOn(ideas.generation, 'draftBreakdown').mockImplementation(() => {
    started()
    return new Promise((r) => {
      resolve = r
    })
  })
  const pending = ideas.request(command)
  await ready
  idea = await request({
    action: 'edit',
    ideaId: idea.id,
    title: idea.title,
    objective: 'New objective'
  })
  resolve({ content: breakdown(idea) })
  expect(await pending).toMatchObject({ ok: false, error: expect.stringMatching(/changed/) })
  expect((await state()).ideas[0].breakdowns).toEqual(previous.breakdowns)
})

test('cancelling immediately before generation startup preserves the prior draft', async () => {
  const idea = await savedBreakdown(await reviewedIdea())
  const generate = jest
    .spyOn(ideas.generation, 'draftBreakdown')
    .mockResolvedValue({ content: breakdown(idea) })
  const pending = ideas.request({
    action: 'generateBreakdown',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    revisionId: idea.revisions[0].id,
    baseBreakdownId: idea.breakdowns![0].id
  })
  expect(await ideas.request({ action: 'cancelGeneration', ideaId: idea.id })).toMatchObject({
    ok: true
  })
  expect(await pending).toMatchObject({ ok: false, error: expect.stringMatching(/cancelled/) })
  expect(generate).not.toHaveBeenCalled()
  expect((await state()).ideas[0]).toEqual(idea)
})

async function deliveredBatch(): Promise<Idea> {
  let idea = await savedBreakdown(await reviewedIdea())
  idea = await request({
    action: 'reviewBreakdown',
    ideaId: idea.id,
    breakdownId: idea.breakdowns![0].id
  })
  jest.spyOn(conversations.ideaAgents, 'captureExecutionMethods').mockResolvedValue(methods)
  const result = await createBatch(idea)
  if (!result.ok) throw Error(result.error)
  return (await state()).ideas[0]
}
async function revised(idea: Idea): Promise<Idea> {
  const revision = idea.revisions.at(-1)!
  const draft = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: revision.id,
    content: {
      ...revision.content,
      requirements: revision.content.requirements.map((r) => ({
        ...r,
        text: 'Updated behavior',
        acceptanceCriteria: r.acceptanceCriteria.map((criterion, index) =>
          index === 0 ? { ...criterion, text: 'Verify the updated behavior' } : criterion
        )
      }))
    }
  })
  return request({
    action: 'reviewSpecification',
    ideaId: idea.id,
    revisionId: draft.revisions.at(-1)!.id
  })
}

test('adoption invalidates unstarted plans while active scopes stay immutable and follow-up creation is repeat-safe', async () => {
  let idea = await deliveredBatch()
  const item = (await state()).workItems[0]
  const original = structuredClone(item.executionInput!)
  idea = await revised(idea)
  expect((await state()).workItems[0].executionInput).toEqual(original)
  const adopt = {
    action: 'adoptSpecification' as const,
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id,
    workItemId: item.id,
    inputId: original.id,
    mode: 'adopt' as const,
    conversationId: idea.conversationIds[0]
  }
  expect(await ideas.request(adopt)).toMatchObject({ ok: true })
  const updated = (await state()).workItems[0]
  expect(updated.executionInput?.requirements[0].text).toBe('Updated behavior')
  expect(updated.timeline.at(-1)?.type).toBe('moved_to_draft')
  expect(await ideas.request(adopt)).toMatchObject({
    ok: false,
    error: expect.stringMatching(/input changed/)
  })
  await persistence.update((s) => ({
    ok: true,
    value: {
      ...s,
      workItems: s.workItems.map((i) => ({
        ...i,
        workspace: { baseCommit: 'a'.repeat(40), branch: 'cubit/slice' }
      }))
    }
  }))
  const current = idea.revisions.at(-1)!
  idea = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: current.id,
    content: { ...current.content, constraints: 'Changed accepted scope' }
  })
  idea = await request({
    action: 'reviewSpecification',
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id
  })
  const active = {
    ...adopt,
    inputId: updated.executionInput!.id,
    revisionId: idea.revisions.at(-1)!.id
  }
  expect(await ideas.request(active)).toMatchObject({
    ok: false,
    error: expect.stringMatching(/Started work/)
  })
  expect((await state()).workItems[0].executionInput).toEqual(updated.executionInput)
  const results = await Promise.all([
    ideas.request({ ...active, mode: 'followUp' }),
    ideas.request({ ...active, mode: 'followUp' })
  ])
  expect(results.every((r) => r.ok)).toBe(true)
  const all = (await state()).workItems
  expect(all).toHaveLength(2)
  expect(all[0].executionInput).toEqual(updated.executionInput)
  expect(all[1].executionInput).toMatchObject({
    supersedesWorkItemId: item.id,
    specificationRevisionId: idea.revisions.at(-1)!.id
  })
  expect(all[1].workspace).toBeNull()
})

test('removed linked references block adoption by name and accept an explicitly chosen replacement without renaming work', async () => {
  let idea = await deliveredBatch()
  const item = (await state()).workItems[0]
  const original = structuredClone(item.executionInput!)
  const replacementReqId = randomUUID()
  const rev = idea.revisions.at(-1)!
  idea = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: rev.id,
    content: {
      ...rev.content,
      requirements: [
        {
          id: replacementReqId,
          number: 2,
          text: 'Replacement behavior',
          acceptanceCriteria: [
            { id: randomUUID(), number: 2, text: 'Verify replacement behavior', sources: [] }
          ],
          sources: [],
          decisionIds: [],
          questionIds: []
        }
      ]
    }
  })
  idea = await request({
    action: 'reviewSpecification',
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id
  })
  const removedReqId = original.requirements[0].id
  const baseCommand = {
    action: 'adoptSpecification' as const,
    ideaId: idea.id,
    revisionId: idea.revisions.at(-1)!.id,
    workItemId: item.id,
    inputId: original.id,
    mode: 'adopt' as const,
    conversationId: idea.conversationIds[0]
  }

  expect(await ideas.request(baseCommand)).toMatchObject({
    ok: false,
    error: expect.stringMatching(/A working behavior/)
  })
  expect(
    await ideas.request({
      ...baseCommand,
      replacements: { requirements: { [removedReqId]: randomUUID() } }
    })
  ).toMatchObject({
    ok: false,
    error: expect.stringMatching(/A working behavior/)
  })
  const unchanged = (await state()).workItems[0]
  expect(unchanged.name).toBe(item.name)
  expect(unchanged.executionInput).toEqual(original)

  expect(
    await ideas.request({
      ...baseCommand,
      replacements: { requirements: { [removedReqId]: replacementReqId } }
    })
  ).toMatchObject({ ok: true })
  const replaced = (await state()).workItems[0]
  expect(replaced.name).toBe(item.name)
  expect(replaced.executionInput?.ticket.requirementIds).toEqual([replacementReqId])
  expect(replaced.executionInput?.requirements.map((r) => r.text)).toEqual(['Replacement behavior'])
})

/** Saves a revision that lists an adopted decision which no requirement is linked to. */
async function ideaWithUncoveredDecision(): Promise<{ idea: Idea; decisionId: string }> {
  const reviewed = await reviewedIdea()
  const decisionId = randomUUID()
  const conversationId = reviewed.conversationIds[0]
  const source = { conversationId, turnId: randomUUID(), messageId: randomUUID() }
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      ideas: state.ideas.map((idea) => ({
        ...idea,
        findings: [
          { id: decisionId, text: 'Send email', sources: [source], status: 'adopted' as const }
        ]
      }))
    }
  }))
  const idea = await request({
    action: 'saveSpecification',
    ideaId: reviewed.id,
    baseRevisionId: reviewed.revisions[0].id,
    content: { ...reviewed.revisions[0].content, decisionIds: [decisionId] }
  })
  return { idea, decisionId }
}

test('an uncovered decision blocks approval until a requirement is linked to it', async () => {
  const { idea, decisionId } = await ideaWithUncoveredDecision()
  const revision = idea.revisions[1]
  const review = { action: 'reviewSpecification' as const, ideaId: idea.id }
  expect(await ideas.request({ ...review, revisionId: revision.id })).toMatchObject({
    ok: false,
    error: 'No requirement covers decision “Send email”'
  })
  const [requirement] = revision.content.requirements
  const linked = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: revision.id,
    content: {
      ...revision.content,
      requirements: [{ ...requirement, decisionIds: [decisionId] }]
    }
  })
  const approved = await request({ ...review, revisionId: linked.revisions[2].id })
  expect(approved.revisions[2].reviewedAt).not.toBeNull()
})

test('an exclusion with a reason stays with its revision and reaches the Breakdown', async () => {
  const { idea, decisionId } = await ideaWithUncoveredDecision()
  const revision = idea.revisions[1]
  const subject = { kind: 'decision' as const, recordId: decisionId }
  const exclude = {
    action: 'excludeScope' as const,
    ideaId: idea.id,
    revisionId: revision.id,
    subject,
    reason: 'Email comes later'
  }
  expect(await ideas.request({ ...exclude, reason: ' ' })).toMatchObject({ ok: false })
  expect(
    await ideas.request({ ...exclude, subject: { ...subject, recordId: randomUUID() } })
  ).toMatchObject({ ok: false })
  let current = await request(exclude)
  const recorded = { ...subject, text: 'Send email', reason: 'Email comes later' }
  expect(current.revisions[1].exclusions).toMatchObject([recorded])

  const include = {
    action: 'includeScope' as const,
    ideaId: idea.id,
    revisionId: revision.id,
    subject
  }
  current = await request(include)
  expect(current.revisions[1].exclusions).toEqual([])
  await request(exclude)
  const review = {
    action: 'reviewSpecification' as const,
    ideaId: idea.id,
    revisionId: revision.id
  }
  current = await request(review)
  expect(await ideas.request(include)).toMatchObject({
    ok: false,
    error: expect.stringContaining('already reviewed')
  })

  const content = breakdown(current)
  const save = {
    action: 'saveBreakdown' as const,
    ideaId: idea.id,
    revisionId: revision.id,
    baseBreakdownId: null
  }
  content.tickets[0].decisionIds = [decisionId]
  expect(await ideas.request({ ...save, content })).toMatchObject({
    ok: false,
    error: expect.stringContaining('Unknown decision reference')
  })
  await savedBreakdown(current)

  const prompted = jest
    .spyOn(generation, 'generateIdeaContent')
    .mockResolvedValue(breakdown(current))
  await generateBreakdown({
    idea: current,
    conversations: []
  } as unknown as Parameters<typeof generateBreakdown>[0])
  const context = prompted.mock.calls[0][4]!
  expect(context).toMatchObject({
    findings: [],
    excludedScope: [{ text: 'Send email', reason: 'Email comes later' }],
    currentSpecification: { decisionIds: [] }
  })

  const next = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: revision.id,
    content: { ...revision.content, nonGoals: 'Push messages' }
  })
  // It stays visible in later revisions, and takes effect there until the user includes it again.
  expect(next.revisions[2].exclusions).toMatchObject([recorded])
  await request({ ...include, revisionId: next.revisions[2].id })
  expect(await ideas.request({ ...review, revisionId: next.revisions[2].id })).toMatchObject({
    ok: false,
    error: 'No requirement covers decision “Send email”'
  })
})

test('an open blocking question prevents approval until it is answered or excluded', async () => {
  let idea = await reviewedIdea()
  idea = await request({
    action: 'addQuestion',
    ideaId: idea.id,
    text: 'Which mail server?',
    blocking: true
  })
  idea = await request({
    action: 'saveSpecification',
    ideaId: idea.id,
    baseRevisionId: idea.revisions[0].id,
    content: idea.revisions[0].content
  })
  const target = { ideaId: idea.id, revisionId: idea.revisions[1].id }
  expect(await ideas.request({ action: 'reviewSpecification', ...target })).toMatchObject({
    ok: false,
    error: 'Answer blocking question “Which mail server?”'
  })
  await request({
    action: 'excludeScope',
    ...target,
    subject: { kind: 'question', recordId: idea.questions[0].id },
    reason: 'No email in this revision'
  })
  expect(await ideas.request({ action: 'reviewSpecification', ...target })).toMatchObject({
    ok: true
  })
})
