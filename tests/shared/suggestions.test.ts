import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import {
  completedDiscussionMessageIds,
  mergeDiscussionSuggestions,
  settleSuggestion,
  unanalyzedMessageCount
} from '../../src/shared/ideas/suggestions.ts'
import type { IdeaSource } from '../../src/shared/ideas/ideas.ts'

function source(messageId = randomUUID()): IdeaSource {
  return { conversationId: randomUUID(), turnId: randomUUID(), messageId }
}

const emptyIdea = { findings: [], questions: [], dismissedQuestions: [] }

test('counts only completed discussion messages not yet analyzed', () => {
  const m1 = randomUUID()
  const m2 = randomUUID()
  const m3 = randomUUID()
  const m4 = randomUUID()
  const conversations = [
    {
      turns: [
        { status: 'completed', messages: [{ id: m1 }, { id: m2 }] },
        { status: 'active', messages: [{ id: m3 }] },
        { status: 'failed', messages: [{ id: randomUUID() }] },
        { status: 'completed', messages: [{ id: m4 }] }
      ]
    }
  ]
  assert.deepEqual(completedDiscussionMessageIds(conversations), [m1, m2, m4])
  assert.equal(unanalyzedMessageCount(conversations, undefined), 3)
  assert.equal(unanalyzedMessageCount(conversations, { analyzedMessageIds: [m1, m2] }), 1)
  assert.equal(unanalyzedMessageCount(conversations, { analyzedMessageIds: [m1, m2, m4] }), 0)
})

test('incremental merge keeps earlier suggestions with old provenance and merges by ID and source', () => {
  const s1 = source()
  const s2 = source()
  const s3 = source()
  const q1 = randomUUID()
  const q2 = randomUUID()
  const first = mergeDiscussionSuggestions({
    incoming: {
      title: 'First title',
      objective: 'First objective',
      findings: [
        { text: 'Use SQLite', sources: [s1] },
        { text: 'Keep local backups', sources: [s1] }
      ],
      questions: [{ text: 'Which format?', blocking: true, sources: [s1] }],
      answers: [{ questionId: q1, answer: 'JSON', sources: [s1] }]
    },
    idea: {
      findings: [],
      questions: [
        { id: q1, text: 'Format?', answer: null },
        { id: q2, text: 'Theme?', answer: null }
      ],
      dismissedQuestions: []
    },
    analyzedMessageIds: [s1.messageId],
    provenance: {
      providerId: 'codex',
      modelId: 'old-model',
      extractedAt: '2026-01-01T10:00:00.000Z'
    },
    mode: 'incremental'
  })
  assert.equal(first.findings.length, 2)
  assert.equal(first.findings[0].modelId, 'old-model')
  assert.equal(first.findings[0].providerId, 'codex')
  const keptId = first.findings[0].id
  const updatedId = first.findings[1].id
  const questionId = first.questions[0].id
  const answerId = first.answers[0].id

  const merged = mergeDiscussionSuggestions({
    previous: first,
    incoming: {
      title: 'Updated title',
      objective: 'Updated objective',
      findings: [
        { id: updatedId, text: 'Keep encrypted local backups', sources: [s2] },
        { text: 'Support offline mode', sources: [s2] }
      ],
      questions: [
        { text: 'Which format?', blocking: true, sources: [s1] },
        { text: 'Which theme?', blocking: false, sources: [s2] }
      ],
      answers: [
        { questionId: q1, answer: 'JSON or YAML', sources: [s2] },
        { questionId: q2, answer: 'Dark', sources: [s3] }
      ]
    },
    idea: {
      findings: [],
      questions: [
        { id: q1, text: 'Format?', answer: null },
        { id: q2, text: 'Theme?', answer: null }
      ],
      dismissedQuestions: []
    },
    analyzedMessageIds: [s2.messageId, s3.messageId],
    provenance: {
      providerId: 'claude',
      modelId: 'new-model',
      extractedAt: '2026-01-01T11:00:00.000Z'
    },
    mode: 'incremental'
  })

  assert.equal(merged.providerId, 'claude')
  assert.equal(merged.modelId, 'new-model')
  assert.deepEqual(merged.analyzedMessageIds, [s1.messageId, s2.messageId, s3.messageId])

  // Untouched earlier finding keeps its ID and old model provenance.
  assert.deepEqual(merged.findings[0], first.findings[0])
  assert.equal(merged.findings[0].id, keptId)
  assert.equal(merged.findings[0].modelId, 'old-model')

  // ID-matched finding preserves ID, merges sources, and gets new wording and provenance.
  assert.equal(merged.findings[1].id, updatedId)
  assert.equal(merged.findings[1].text, 'Keep encrypted local backups')
  assert.deepEqual(merged.findings[1].sources, [s1, s2])
  assert.equal(merged.findings[1].modelId, 'new-model')

  // New finding gets a new ID and new provenance.
  assert.equal(merged.findings[2].text, 'Support offline mode')
  assert.equal(merged.findings[2].modelId, 'new-model')

  // Unchanged repeated question in incremental mode keeps its ID and old model provenance.
  assert.equal(merged.questions[0].id, questionId)
  assert.equal(merged.questions[0].modelId, 'old-model')
  assert.equal(merged.questions[1].text, 'Which theme?')
  assert.equal(merged.questions[1].modelId, 'new-model')

  // Answer matched by questionId keeps its ID so open edits stay attached.
  assert.equal(merged.answers[0].id, answerId)
  assert.equal(merged.answers[0].answer, 'JSON or YAML')
  assert.deepEqual(merged.answers[0].sources, [s1, s2])
  assert.equal(merged.answers[0].modelId, 'new-model')
  assert.equal(merged.answers[1].questionId, q2)
})

test('full reanalysis preserves settled suggestions even when edited before saving', () => {
  const s1 = source()
  const s2 = source()
  const initial = mergeDiscussionSuggestions({
    incoming: {
      title: 'Title',
      objective: 'Objective',
      findings: [
        { text: 'Use SQLite', sources: [s1] },
        { text: 'Keep history', sources: [s1] }
      ],
      questions: [
        { text: 'Which format?', blocking: true, sources: [s1] },
        { text: 'Which theme?', blocking: false, sources: [s1] }
      ],
      answers: []
    },
    idea: emptyIdea,
    analyzedMessageIds: [s1.messageId],
    provenance: {
      providerId: 'codex',
      modelId: 'old-model',
      extractedAt: '2026-01-01T10:00:00.000Z'
    },
    mode: 'full'
  })

  // User edits "Use SQLite" -> "Use SQLite locally" and keeps it, and discards "Which format?".
  const afterKeep = settleSuggestion(initial, 'finding', initial.findings[0].id)
  const afterDiscard = settleSuggestion(afterKeep, 'question', initial.questions[0].id)
  assert.equal(afterDiscard?.findings.length, 1)
  assert.equal(afterDiscard?.questions.length, 1)

  const reanalyzed = mergeDiscussionSuggestions({
    previous: afterDiscard,
    incoming: {
      title: 'Title',
      objective: 'Objective',
      findings: [
        { text: 'Use SQLite', sources: [s1] },
        { text: 'Keep history', sources: [s1] },
        { text: 'Add export', sources: [s2] }
      ],
      questions: [
        { text: 'Which format?', blocking: true, sources: [s1] },
        { text: 'Which theme?', blocking: false, sources: [s1] }
      ],
      answers: []
    },
    idea: {
      findings: [{ text: 'Use SQLite locally' }],
      questions: [],
      dismissedQuestions: ['Which format?']
    },
    analyzedMessageIds: [s1.messageId, s2.messageId],
    provenance: {
      providerId: 'codex',
      modelId: 'new-model',
      extractedAt: '2026-01-01T12:00:00.000Z'
    },
    mode: 'full'
  })

  assert.deepEqual(
    reanalyzed.findings.map((item) => item.text),
    ['Keep history', 'Add export']
  )
  assert.equal(reanalyzed.findings[0].id, initial.findings[1].id)
  assert.equal(reanalyzed.findings[0].modelId, 'new-model')
  assert.deepEqual(
    reanalyzed.questions.map((item) => item.text),
    ['Which theme?']
  )
  assert.equal(reanalyzed.questions[0].id, initial.questions[1].id)
})
