import { randomUUID } from 'node:crypto'
import {
  extractSpecificationEvidence,
  fitPromptText,
  specificationBudget
} from '../../../src/main/ideas/specificationEvidence.ts'
import { generateSpecification } from '../../../src/main/ideas/generateSpecification.ts'
import {
  ideaPrompt,
  InvalidIdeaResponse,
  runIdeaPrompt,
  type IdeaGenerationInput
} from '../../../src/main/ideas/generateIdeaContent.ts'
import type { ConversationRecord } from '../../../src/shared/conversations.ts'
import { promptContext, startIdeaRuntime } from '../../support/ideaRuntime.ts'
import type { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import { z } from 'zod'

test('retries when the provider returns the schema rather than evidence data', async () => {
  const schema = z.object({ entries: z.array(z.string()), conflicts: z.array(z.string()) }).strict()
  const responses = [
    JSON.stringify(z.toJSONSchema(schema)),
    JSON.stringify({ entries: ['decision'], conflicts: [] })
  ]
  let current = ''
  const send = jest.fn(async (_request: { prompt: string }) => {
    void _request
    current = responses.shift()!
  })
  const generator = {
    send,
    whenFinished: async () => {},
    projection: () => ({ turns: [{ status: 'completed' }] }),
    get finalAssistantText() {
      return current
    },
    dispose: () => {}
  } as unknown as RuntimeConversation
  const input = {
    generator,
    cwd: '',
    connect: async () => {
      throw new Error('Not called')
    }
  } as unknown as IdeaGenerationInput
  const prompt = ideaPrompt(schema, 'Extract evidence', '', {})
  const result = await runIdeaPrompt(input, schema, {
    prompt,
    stage: 'Evidence extraction',
    final: true
  })
  expect(result.entries).toEqual(['decision'])
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][0].prompt).toContain('You returned the JSON Schema itself')
  expect(JSON.parse(send.mock.calls[1][0].prompt.split('\nContext:\n')[1])).toEqual({})
})

test('reserves room for citation feedback in a full prompt', async () => {
  const schema = z.object({ source: z.string() })
  const send = jest.fn<Promise<void>, [{ prompt: string }]>().mockResolvedValue(undefined)
  const generator = {
    send,
    whenFinished: async () => {},
    projection: () => ({ turns: [{ status: 'completed' }] }),
    finalAssistantText: '{"source":"S1"}',
    dispose: () => {}
  } as unknown as RuntimeConversation
  const input = { generator, cwd: '', contextTokens: 8192 } as IdeaGenerationInput
  const build = (text: string): string => ideaPrompt(schema, 'Extract', '', { text })
  const prompt = build('x'.repeat(specificationBudget(input) - Buffer.byteLength(build(''))))
  const validate = jest.fn().mockImplementationOnce(() => {
    throw new InvalidIdeaResponse(`Invalid citation. ${'あ'.repeat(1000)}`)
  })

  await runIdeaPrompt(input, schema, {
    prompt,
    stage: 'Extraction',
    final: true,
    validate
  })

  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][0].prompt).toContain('Invalid citation.')
  expect(Buffer.byteLength(send.mock.calls[1][0].prompt)).toBeLessThanOrEqual(12_288)
})

test('inserts retry feedback literally even when it contains replacement patterns', async () => {
  const schema = z.object({ value: z.string() }).strict()
  const responses = [JSON.stringify({ value: 'v', "$'": 1 }), JSON.stringify({ value: 'v' })]
  let current = ''
  const send = jest.fn<Promise<void>, [{ prompt: string }]>().mockImplementation(async () => {
    current = responses.shift()!
  })
  const generator = {
    send,
    whenFinished: async () => {},
    projection: () => ({ turns: [{ status: 'completed' }] }),
    get finalAssistantText() {
      return current
    },
    dispose: () => {}
  } as unknown as RuntimeConversation
  const input = { generator, cwd: '' } as unknown as IdeaGenerationInput
  const prompt = ideaPrompt(schema, 'Extract', '', { text: 'context marker' })
  await runIdeaPrompt(input, schema, { prompt, stage: 'Extraction', final: true })
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][0].prompt.split('context marker')).toHaveLength(2)
})

interface EvidenceContext {
  messages: Array<{ source: string; contextOnly?: boolean }>
  ledger: unknown[]
}

interface Statement {
  role?: 'user' | 'assistant'
  content: string
}

/** A discussion with one completed Turn for each statement. */
function discuss(statements: Statement[]): IdeaGenerationInput {
  const turns = statements.map(({ role = 'user', content }, index) => ({
    id: randomUUID(),
    status: 'completed',
    messages: [
      { id: randomUUID(), role, content, createdAt: new Date(2026, 0, 1, 0, index).toISOString() }
    ]
  }))
  return {
    idea: { title: 'Example', objective: 'Build it', findings: [], questions: [], revisions: [] },
    conversations: [{ id: randomUUID(), turns } as unknown as ConversationRecord],
    cwd: '',
    target: null
  } as unknown as IdeaGenerationInput
}

function longDiscussion(count: number, size: number): IdeaGenerationInput {
  return discuss(
    Array.from({ length: count }, (_, index) => ({
      content: `Decision ${index}: ${'a'.repeat(size)}`
    }))
  )
}

const entry = (
  sources: string[],
  text = 'Decision',
  status = 'accepted'
): { text: string; status: string; sources: string[] } => ({ text, status, sources })

const isExtraction = (prompt: string): boolean => prompt.startsWith('Update decision evidence')

/** Extracts one decision from every chunk. */
function decideOnce(prompt: string): unknown {
  const { messages } = promptContext<EvidenceContext>(prompt)
  return { entries: [entry([messages.at(-1)!.source])], conflicts: [] }
}

const stagedDraft = {
  problem: 'Problem',
  intendedBehavior: 'Behavior',
  constraints: '',
  nonGoals: '',
  sources: ['S1'],
  requirements: [
    {
      existingId: null,
      text: 'Requirement',
      acceptanceCriteria: [{ existingId: null, text: 'Criterion', sources: ['S1'] }],
      sources: ['S1']
    }
  ]
}

function largestPrompt(prompts: string[]): number {
  return Math.max(...prompts.map((prompt) => Buffer.byteLength(prompt)))
}

test('processes an 80 KB discussion with one call per chunk and preserves sources', async () => {
  const input = longDiscussion(20, 3980)
  const { connect, prompts } = startIdeaRuntime(decideOnce)
  const result = await extractSpecificationEvidence({ ...input, connect }, 24_000)
  expect(prompts.length).toBeLessThan(30)
  expect(largestPrompt(prompts)).toBeLessThanOrEqual(24_000)
  expect(result.entries).toHaveLength(prompts.length)
  const [{ id: conversationId, turns }] = input.conversations
  expect(result.sources).toEqual(
    turns.map(({ id, messages }) => ({ conversationId, turnId: id, messageId: messages[0].id }))
  )
})

test('retains an earlier decision and links both messages when a later chunk conflicts', async () => {
  const { connect } = startIdeaRuntime((prompt) =>
    promptContext<EvidenceContext>(prompt).ledger.length
      ? { entries: [], conflicts: [{ earlier: 1, text: 'Seems inconsistent', sources: ['S2'] }] }
      : { entries: [entry(['S1'], 'Earlier decision')], conflicts: [] }
  )
  const result = await extractSpecificationEvidence({ ...longDiscussion(2, 3500), connect }, 8_000)
  expect(result.entries[0]).toEqual(entry(['S1'], 'Earlier decision'))
  expect(result.entries.find(({ status }) => status === 'unresolved')?.sources).toEqual([
    'S1',
    'S2'
  ])
})

test('drafts a long discussion and resolves cited labels to original messages', async () => {
  const input = { ...longDiscussion(1, 30_000), contextTokens: 16_000 }
  const { connect } = startIdeaRuntime((prompt) => {
    if (!isExtraction(prompt)) return stagedDraft
    const first = !promptContext<EvidenceContext>(prompt).ledger.length
    return {
      entries: Array.from({ length: first ? 75 : 0 }, () =>
        entry(['S1'], 'Requirement '.repeat(30))
      ),
      conflicts: []
    }
  })
  const result = await generateSpecification({ ...input, connect })
  const [{ id: conversationId, turns }] = input.conversations
  expect(result.requirements[0].sources).toEqual([
    { conversationId, turnId: turns[0].id, messageId: turns[0].messages[0].id }
  ])
})

test('fits chunks within the budget of a model with a small context', async () => {
  const { connect, prompts } = startIdeaRuntime(() => ({ entries: [], conflicts: [] }))
  const input = { ...longDiscussion(2, 2500), contextTokens: 8192, connect }
  const budget = specificationBudget(input)
  await extractSpecificationEvidence(input, budget)
  expect(prompts.length).toBeGreaterThan(0)
  expect(largestPrompt(prompts)).toBeLessThanOrEqual(budget)
})

test('keeps chunk prompts within budget as the ledger grows', async () => {
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    const { messages } = promptContext<EvidenceContext>(prompt)
    return {
      entries: Array.from({ length: 5 }, () => entry([messages[0].source], 'd'.repeat(300))),
      conflicts: []
    }
  })
  const result = await extractSpecificationEvidence(
    { ...longDiscussion(24, 3900), connect },
    24_000
  )
  expect(largestPrompt(prompts)).toBeLessThanOrEqual(24_000)
  expect(result.entries).toHaveLength(prompts.length * 5)
})

test.each([
  ['citation', { entries: [entry(['S999'])], conflicts: [] }, 'outside the evidence supplied'],
  [
    'conflict',
    { entries: [], conflicts: [{ earlier: 40, text: 'x', sources: ['S1'] }] },
    'absent from the supplied ledger'
  ]
])('asks again after a %s that the chunk does not support', async (_name, invalid, feedback) => {
  const replies: unknown[] = [invalid, { entries: [entry(['S1'])], conflicts: [] }]
  const { connect, prompts } = startIdeaRuntime(() => replies.shift())
  const result = await extractSpecificationEvidence({ ...longDiscussion(1, 10), connect }, 24_000)
  expect(prompts).toHaveLength(2)
  expect(prompts[1]).toContain(feedback)
  expect(result.entries).toEqual([entry(['S1'])])
})

test('asks again when an entry cites only the message repeated for context', async () => {
  const input = discuss([
    { role: 'assistant', content: 'y'.repeat(3000) },
    { content: 'z'.repeat(3000) }
  ])
  let rejected = false
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    const repeated = promptContext<EvidenceContext>(prompt).messages.some((m) => m.contextOnly)
    if (!repeated) return { entries: [], conflicts: [] }
    const sources = rejected ? ['S1', 'S2'] : ['S1']
    rejected = true
    return { entries: [entry(sources)], conflicts: [] }
  })
  const result = await extractSpecificationEvidence({ ...input, connect }, 6_000)
  expect(prompts.filter((prompt) => prompt.includes('not marked contextOnly'))).toHaveLength(1)
  expect(result.entries).toEqual([entry(['S1', 'S2'])])
})

test('fails clearly when the staged ledger holds no human decisions', async () => {
  const { connect, prompts } = startIdeaRuntime(() => ({
    entries: [entry(['S1'], 'Maybe', 'proposed')],
    conflicts: []
  }))
  const input = { ...longDiscussion(1, 30_000), contextTokens: 16_000, connect }
  await expect(generateSpecification(input)).rejects.toThrow('no human decisions')
  expect(prompts.every(isExtraction)).toBe(true)
})

test.each([
  'context_length_exceeded',
  "Codex ran out of room in the model's context window. Start a new thread."
])('drafts in stages of half the size after the provider reports: %s', async (failure) => {
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    if (prompts.length === 1) throw new Error(failure)
    return isExtraction(prompt) ? decideOnce(prompt) : stagedDraft
  })
  const input = { ...longDiscussion(1, 10_000), connect }
  await generateSpecification(input)
  expect(prompts.length).toBeGreaterThan(2)
  expect(largestPrompt(prompts.slice(1))).toBeLessThanOrEqual(
    Math.floor(specificationBudget(input) / 2)
  )
})

test('does not treat an output-token limit as an input overflow', async () => {
  const { connect, prompts } = startIdeaRuntime(() => {
    throw new Error('Response exceeded maximum output tokens')
  })
  await expect(generateSpecification({ ...longDiscussion(1, 10_000), connect })).rejects.toThrow(
    'maximum output tokens'
  )
  expect(prompts).toHaveLength(1)
})

test('keeps the current specification and every requirement and criterion ID when redrafting in stages', async () => {
  const requirements = Array.from({ length: 20 }, (_, index) => ({
    id: randomUUID(),
    number: index + 1,
    text: `Requirement ${index}`,
    acceptanceCriteria: [
      { id: randomUUID(), number: index + 1, text: `Criterion ${index}`, sources: [] }
    ],
    sources: [],
    decisionIds: [],
    questionIds: []
  }))
  const input = longDiscussion(1, 10_000)
  const idea = {
    ...input.idea,
    revisions: [
      {
        content: {
          problem: 'Existing problem',
          intendedBehavior: 'Existing behavior',
          constraints: 'Existing constraint',
          nonGoals: 'Existing non-goal',
          requirements
        }
      }
    ]
  } as unknown as IdeaGenerationInput['idea']
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    if (isExtraction(prompt)) return decideOnce(prompt)
    if (prompt.includes('"currentRequirements"')) return stagedDraft
    throw new Error('context_length_exceeded')
  })
  await generateSpecification({ ...input, idea, contextTokens: 16_000, connect })
  expect(prompts.at(-1)).toContain('Existing constraint')
  for (const requirement of requirements) {
    expect(prompts.at(-1)).toContain(requirement.id)
    expect(prompts.at(-1)).toContain(requirement.acceptanceCriteria[0].id)
  }
})

test('asks again after invalid citations on the direct drafting path', async () => {
  const input = longDiscussion(1, 10)
  const [{ id: conversationId, turns }] = input.conversations
  const source = { conversationId, turnId: turns[0].id, messageId: turns[0].messages[0].id }
  const draft = (cited: typeof source): unknown => ({
    ...stagedDraft,
    sources: [cited],
    requirements: [
      {
        ...stagedDraft.requirements[0],
        acceptanceCriteria: [{ existingId: null, text: 'Criterion', sources: [cited] }],
        sources: [cited]
      }
    ]
  })
  const replies = [draft({ ...source, messageId: randomUUID() }), draft(source)]
  const { connect, prompts } = startIdeaRuntime(() => replies.shift())
  const result = await generateSpecification({ ...input, connect })
  expect(prompts).toHaveLength(2)
  expect(result.requirements[0].sources).toEqual([source])
})

test('a text prefix counts every character as JSON writes it', () => {
  const bytes = (text: string): number => Buffer.byteLength(JSON.stringify(text)) - 2
  const characters = [
    ...Array.from({ length: 0x3000 }, (_, code) => String.fromCodePoint(code)),
    ...[
      '\ud7ff',
      '\ud800',
      '\udbff',
      '\udc00',
      '\udfff',
      '\ue000',
      '\uffff',
      '\u{10000}',
      '\u{10ffff}'
    ]
  ]
  for (const character of characters) {
    const size = bytes(character)
    if (fitPromptText(character, size) !== character || fitPromptText(character, size - 1) !== '')
      throw new Error(`U+${character.codePointAt(0)!.toString(16)} is not ${size} bytes`)
  }
  const text = 'a"\n\u{1f600}\ud83dz'
  expect(fitPromptText(text, bytes(text))).toBe(text)
  expect(fitPromptText(text, bytes('a"\n') + 3)).toBe('a"\n')
  expect(fitPromptText(text, 0)).toBe('')
})

test('chunking serializes about as much as it sends', async () => {
  const input = longDiscussion(80, 3900)
  const { connect, prompts } = startIdeaRuntime(decideOnce)
  const stringify = jest.spyOn(JSON, 'stringify')
  await extractSpecificationEvidence({ ...input, connect }, 90_000)
  const written = stringify.mock.results.reduce(
    (total, { value }) => total + ((value as string | undefined)?.length ?? 0),
    0
  )
  stringify.mockRestore()
  const sent = prompts.reduce((total, prompt) => total + prompt.length, 0)
  expect(written).toBeLessThan(sent * 6)
})
