import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import {
  setSourceIncluded,
  specificationMaterial,
  specificationSources
} from '../../../src/main/ideas/specificationSources.ts'
import { generateSpecification } from '../../../src/main/ideas/generateSpecification.ts'
import type { IdeaGenerationInput } from '../../../src/main/ideas/generateIdeaContent.ts'
import type { PersistedAppState } from '../../../src/main/persistence/schemas.ts'
import type { ConversationRecord } from '../../../src/shared/conversations.ts'
import type { Idea, IdeaSource } from '../../../src/shared/ideas/ideas.ts'
import { promptContext, startIdeaRuntime } from '../../support/ideaRuntime.ts'

const project = randomUUID()
const earlierProject = randomUUID()

interface TurnOptions {
  status?: 'completed' | 'failed'
  baseline?: string | null
}

function turn(text: string, { status = 'completed', baseline }: TurnOptions = {}): object {
  return {
    id: randomUUID(),
    status,
    messages: [
      { id: randomUUID(), role: 'user', content: text, createdAt: '2026-01-01T00:00:00.000Z' }
    ],
    ...(baseline === undefined
      ? {}
      : { researchBaseline: baseline && { projectId: baseline, repositoryPath: '/repo' } })
  }
}

function discussion(turns: object[], record: Partial<ConversationRecord> = {}): ConversationRecord {
  return { id: randomUUID(), turns, updatedAt: '1', ...record } as unknown as ConversationRecord
}

/** Where the first message of a discussion is. */
function firstMessage({ id, turns }: ConversationRecord): IdeaSource {
  return { conversationId: id, turnId: turns[0].id, messageId: turns[0].messages[0].id }
}

function state(
  conversations: ConversationRecord[],
  idea: Partial<Idea> = {}
): PersistedAppState & { ideas: [Idea] } {
  return {
    conversations,
    ideas: [
      {
        id: randomUUID(),
        title: 'Reports',
        objective: 'Send reports',
        projectId: null,
        archived: false,
        conversationIds: conversations.map(({ id }) => id),
        findings: [],
        questions: [],
        revisions: [],
        updatedAt: '1',
        ...idea
      }
    ]
  } as unknown as PersistedAppState & { ideas: [Idea] }
}

function exclude(saved: PersistedAppState, conversationId: string): PersistedAppState {
  const ideaId = saved.ideas[0].id
  return setSourceIncluded(
    { action: 'setSourceIncluded', ideaId, conversationId, included: false },
    saved
  )
}

const finding = (
  text: string,
  status: Idea['findings'][number]['status'],
  sources: IdeaSource[]
): Idea['findings'][number] => ({ id: randomUUID(), text, status, sources })

test('the counts cover every discussion, and only its completed messages', () => {
  const main = discussion([turn('Send daily'), turn('Stopped', { status: 'failed' })])
  const archived = discussion([turn('Use UTC')], { archivedAt: '2026-01-02T00:00:00.000Z' })
  const empty = discussion([])
  const saved = state([main, archived, empty], {
    findings: [
      finding('UTC only', 'adopted', [firstMessage(archived)]),
      finding('Maybe PDF', 'proposed', [firstMessage(main)])
    ],
    questions: [
      { id: randomUUID(), text: 'Which hour?', blocking: true, answer: null },
      { id: randomUUID(), text: 'Which day?', blocking: true, answer: 'Monday' }
    ],
    revisions: [{ number: 4, content: { requirements: [], sources: [] } }] as never
  })

  const sources = specificationSources(saved, saved.ideas[0])

  assert.deepEqual(sources, {
    discussions: [
      { conversationId: main.id, included: true, messages: 1, unfinished: 1, otherProject: 0 },
      { conversationId: archived.id, included: true, messages: 1, unfinished: 0, otherProject: 0 },
      { conversationId: empty.id, included: true, messages: 0, unfinished: 0, otherProject: 0 }
    ],
    contributing: [main.id, archived.id],
    messages: 2,
    findings: 2,
    leftOutFindings: 0,
    decisions: 1,
    openQuestions: 1,
    revision: 4
  })
})

test('a request holds nothing of an excluded discussion, and decisions stay in force', async () => {
  const main = discussion([turn('Send daily')])
  const future = discussion([turn('FUTURE: live monitoring')])
  const evidence = firstMessage(future)
  const adopted = finding('Times are in UTC', 'adopted', [evidence])
  const requirement = {
    id: randomUUID(),
    number: 1,
    text: 'Show UTC',
    sources: [evidence],
    decisionIds: [adopted.id],
    questionIds: [],
    acceptanceCriteria: [{ id: randomUUID(), number: 1, text: 'UTC is shown', sources: [evidence] }]
  }
  const all = state([main, future], {
    findings: [
      adopted,
      finding('FUTURE: push updates', 'proposed', [evidence]),
      finding('FUTURE: websockets', 'rejected', [evidence]),
      finding('Both agree', 'proposed', [evidence, firstMessage(main)])
    ],
    questions: [
      {
        id: randomUUID(),
        text: 'Which hour?',
        blocking: true,
        answer: 'Eight',
        answerSources: [evidence]
      }
    ],
    revisions: [
      {
        id: randomUUID(),
        number: 1,
        content: {
          problem: 'Problem',
          intendedBehavior: 'Behavior',
          constraints: '',
          nonGoals: '',
          decisionIds: [adopted.id],
          sources: [evidence],
          requirements: [requirement]
        }
      }
    ] as never
  })
  const saved = exclude(all, future.id)
  const counts = specificationSources(saved, saved.ideas[0])
  assert.deepEqual(
    [counts.contributing.length, counts.messages, counts.findings, counts.leftOutFindings],
    [1, 1, 2, 2]
  )
  assert.equal(counts.decisions, 1)
  assert.deepEqual(
    counts.discussions.map(({ included, messages }) => [included, messages]),
    [
      [true, 1],
      [false, 1]
    ]
  )

  const { connect, prompts } = startIdeaRuntime((prompt) => {
    const { messages } = promptContext<{ messages: Array<{ source: IdeaSource }> }>(prompt)
    const sources = [messages[0].source]
    return {
      problem: 'Problem',
      intendedBehavior: 'Behavior',
      constraints: '',
      nonGoals: '',
      sources,
      requirements: [
        {
          existingId: requirement.id,
          text: 'Show UTC',
          sources: [],
          acceptanceCriteria: [{ existingId: null, text: 'Sent', sources }]
        }
      ]
    }
  })
  const { idea, records } = specificationMaterial(saved, saved.ideas[0])
  const content = await generateSpecification({
    idea,
    conversations: records,
    connect,
    cwd: process.cwd(),
    target: null
  } as unknown as IdeaGenerationInput)

  assert.equal(prompts.length, 1)
  for (const hidden of ['FUTURE', future.id, evidence.messageId])
    assert.ok(!prompts[0].includes(hidden), hidden)
  for (const kept of ['Times are in UTC', 'Eight', 'Show UTC', 'Both agree'])
    assert.ok(prompts[0].includes(kept), kept)
  assert.deepEqual(content.decisionIds, [adopted.id])
  // Nothing that was supplied supports it, so it must not claim another message.
  assert.deepEqual(content.requirements[0].sources, [])
  assert.match(prompts[0], /Some messages are withheld on purpose/)
})

test('messages that read another Project are counted, unless the discussion leaves it out', () => {
  const turns = (): object[] => [
    turn('Before the Project', { baseline: null }),
    turn('In another Project', { baseline: earlierProject }),
    turn('In this Project', { baseline: project }),
    turn('Unknown')
  ]
  const shared = discussion(turns())
  const withoutProject = discussion(turns(), {
    discussionContext: { mode: 'independent', project: false }
  })
  const saved = state([shared, withoutProject], { projectId: project })
  const { discussions } = specificationSources(saved, saved.ideas[0])
  assert.deepEqual(
    discussions.map(({ otherProject }) => otherProject),
    [2, 1]
  )
})

test('selecting a source keeps the Idea valid for a draft that is being generated', () => {
  const [main, other] = [discussion([turn('One')]), discussion([turn('Two')])]
  const saved = state([main, other])
  const ideaId = saved.ideas[0].id
  const select = (
    from: PersistedAppState,
    conversationId: string,
    included: boolean
  ): PersistedAppState =>
    setSourceIncluded({ action: 'setSourceIncluded', ideaId, conversationId, included }, from)

  const excluded = select(select(saved, other.id, false), other.id, false)
  assert.deepEqual(excluded.ideas[0].excludedConversationIds, [other.id])
  assert.equal(excluded.ideas[0].updatedAt, saved.ideas[0].updatedAt)
  assert.deepEqual(select(excluded, other.id, true).ideas[0].excludedConversationIds, [])

  assert.throws(() => select(saved, randomUUID(), false), /belonging to this Idea/)
  const archived = state([main], { archived: true, id: ideaId })
  assert.throws(() => select(archived, main.id, false), /Reopen the Idea/)
})
