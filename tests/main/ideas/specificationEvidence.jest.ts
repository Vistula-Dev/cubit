import { randomUUID } from 'node:crypto'
import {
  extractSpecificationEvidence,
  specificationBudget
} from '../../../src/main/ideas/specificationEvidence.ts'
import { generateSpecification } from '../../../src/main/ideas/generateSpecification.ts'
import * as generation from '../../../src/main/ideas/generateIdeaContent.ts'
import type { IdeaGenerationInput } from '../../../src/main/ideas/generateIdeaContent.ts'
import type { ConversationRecord } from '../../../src/shared/conversations.ts'
import type { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import { z } from 'zod'

afterEach(() => jest.restoreAllMocks())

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
  const prompt = generation.ideaPrompt(schema, 'Extract evidence', '', {})
  const result = await generation.runIdeaPrompt(input, schema, {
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
  const build = (text: string): string => generation.ideaPrompt(schema, 'Extract', '', { text })
  const prompt = build('x'.repeat(specificationBudget(input) - Buffer.byteLength(build(''))))
  const validate = jest.fn().mockImplementationOnce(() => {
    throw new generation.InvalidIdeaResponse(`Invalid citation. ${'あ'.repeat(1000)}`)
  })

  await generation.runIdeaPrompt(input, schema, {
    prompt,
    stage: 'Extraction',
    final: true,
    validate
  })

  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][0].prompt).toContain('Invalid citation.')
  expect(Buffer.byteLength(send.mock.calls[1][0].prompt)).toBeLessThanOrEqual(12_288)
})

test('processes an 80 KB discussion with one call per chunk and preserves sources', async () => {
  const conversationId = randomUUID()
  const turns = Array.from({ length: 20 }, (_, index) => ({
    id: randomUUID(),
    status: 'completed',
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        content: `Decision ${index}: ${'a'.repeat(3980)}`,
        createdAt: new Date(2026, 0, 1, 0, index).toISOString()
      }
    ]
  }))
  const input = {
    conversations: [{ id: conversationId, turns } as unknown as ConversationRecord]
  } as IdeaGenerationInput
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { prompt }) => {
      const context = JSON.parse(prompt.split('\nContext:\n')[1]) as {
        messages: Array<{ source: string }>
        ledger: unknown[]
      }
      return {
        entries: [
          {
            text: `Decision ${context.messages[0].source}`,
            status: 'accepted',
            sources: [context.messages[0].source]
          }
        ],
        conflicts: []
      } as never
    })
  const result = await extractSpecificationEvidence(input, 24_000)
  expect(request).toHaveBeenCalled()
  expect(request.mock.calls.length).toBeLessThan(30)
  expect(request.mock.calls.every((call) => Buffer.byteLength(call[2].prompt) <= 24_000)).toBe(true)
  expect(result.entries).toHaveLength(request.mock.calls.length)
  expect(result.sources).toHaveLength(20)
  expect(result.sources[0]).toEqual({
    conversationId,
    turnId: turns[0].id,
    messageId: turns[0].messages[0].id
  })
})

test('retains an earlier decision and links both messages when a later chunk conflicts', async () => {
  const conversationId = randomUUID()
  const turns = Array.from({ length: 2 }, (_, index) => ({
    id: randomUUID(),
    status: 'completed',
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        content: `${index} ${'x'.repeat(3500)}`,
        createdAt: new Date(2026, 0, 1, 0, index).toISOString()
      }
    ]
  }))
  const input = {
    conversations: [{ id: conversationId, turns } as unknown as ConversationRecord]
  } as IdeaGenerationInput
  jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { prompt }) => {
      const context = JSON.parse(prompt.split('\nContext:\n')[1]) as {
        messages: Array<{ source: string }>
        ledger: unknown[]
      }
      return (
        context.ledger.length === 0
          ? {
              entries: [{ text: 'Earlier decision', status: 'accepted', sources: ['S1'] }],
              conflicts: []
            }
          : {
              entries: [],
              conflicts: [
                { earlier: 1, text: 'A later request appears inconsistent', sources: ['S2'] }
              ]
            }
      ) as never
    })
  const result = await extractSpecificationEvidence(input, 8_000)
  expect(result.entries[0]).toMatchObject({
    text: 'Earlier decision',
    status: 'accepted',
    sources: ['S1']
  })
  expect(result.entries.find((entry) => entry.status === 'unresolved')).toMatchObject({
    sources: ['S1', 'S2']
  })
})

test('drafts a long discussion and resolves cited labels to original messages', async () => {
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const messageId = randomUUID()
  const input = {
    idea: { title: 'Example', objective: 'Build it', findings: [], questions: [], revisions: [] },
    conversations: [
      {
        id: conversationId,
        turns: [
          {
            id: turnId,
            status: 'completed',
            messages: [
              {
                id: messageId,
                role: 'user',
                content: 'x'.repeat(30_000),
                createdAt: '2026-01-01T00:00:00.000Z'
              }
            ]
          }
        ]
      }
    ],
    contextTokens: 16_000
  } as unknown as IdeaGenerationInput
  jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { prompt, final }) => {
      if (final)
        return {
          problem: 'Problem',
          intendedBehavior: 'Behavior',
          constraints: '',
          nonGoals: '',
          sources: ['S1'],
          requirements: [
            {
              existingId: null,
              text: 'Requirement',
              acceptanceCriteria: ['Criterion'],
              sources: ['S1']
            }
          ]
        } as never
      const context = JSON.parse(prompt.split('\nContext:\n')[1]) as { ledger: unknown[] }
      return {
        entries: context.ledger.length
          ? []
          : Array.from({ length: 75 }, () => ({
              text: 'Requirement '.repeat(30),
              status: 'accepted',
              sources: ['S1']
            })),
        conflicts: []
      } as never
    })
  const result = await generateSpecification(input)
  expect(result.requirements[0].sources).toEqual([{ conversationId, turnId, messageId }])
})

function longDiscussion(count: number, size: number): IdeaGenerationInput {
  const conversationId = randomUUID()
  const turns = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(),
    status: 'completed',
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        content: `Decision ${index}: ${'a'.repeat(size)}`,
        createdAt: new Date(2026, 0, 1, 0, index).toISOString()
      }
    ]
  }))
  return {
    conversations: [{ id: conversationId, turns } as unknown as ConversationRecord]
  } as IdeaGenerationInput
}

test('fits chunks within the budget of a model with a small context', async () => {
  const input = { ...longDiscussion(2, 2500), contextTokens: 8192 }
  const budget = specificationBudget(input)
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockResolvedValue({ entries: [], conflicts: [] } as never)
  await extractSpecificationEvidence(input, budget)
  expect(request).toHaveBeenCalled()
  expect(request.mock.calls.every((call) => Buffer.byteLength(call[2].prompt) <= budget)).toBe(true)
})

test('keeps chunk prompts within budget as the ledger grows', async () => {
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { prompt }) => {
      const context = JSON.parse(prompt.split('\nContext:\n')[1]) as {
        messages: Array<{ source: string }>
      }
      return {
        entries: Array.from({ length: 5 }, () => ({
          text: 'd'.repeat(300),
          status: 'accepted',
          sources: [context.messages[0].source]
        })),
        conflicts: []
      } as never
    })
  const result = await extractSpecificationEvidence(longDiscussion(24, 3900), 24_000)
  expect(request.mock.calls.every((call) => Buffer.byteLength(call[2].prompt) <= 24_000)).toBe(true)
  expect(result.entries.length).toBe(request.mock.calls.length * 5)
})

test('rejects citations outside the chunk inside the retry loop', async () => {
  let validate: ((result: unknown) => void) | undefined
  jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { validate: check }) => {
      validate = check as typeof validate
      return { entries: [], conflicts: [] } as never
    })
  await extractSpecificationEvidence(longDiscussion(1, 10), 24_000)
  expect(() =>
    validate!({ entries: [{ text: 'x', status: 'accepted', sources: ['S999'] }], conflicts: [] })
  ).toThrow(generation.InvalidIdeaResponse)
  expect(() =>
    validate!({ entries: [], conflicts: [{ earlier: 40, text: 'x', sources: ['S1'] }] })
  ).toThrow(generation.InvalidIdeaResponse)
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
  const prompt = generation.ideaPrompt(schema, 'Extract', '', { text: 'context marker' })
  await generation.runIdeaPrompt(input, schema, { prompt, stage: 'Extraction', final: true })
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][0].prompt.split('context marker')).toHaveLength(2)
})

test('rejects entries citing only the context-only overlap message', async () => {
  const conversationId = randomUUID()
  const turns = ['assistant', 'user'].map((role, index) => ({
    id: randomUUID(),
    status: 'completed',
    messages: [
      {
        id: randomUUID(),
        role,
        content: `${role} ${'y'.repeat(3000)}`,
        createdAt: new Date(2026, 0, 1, 0, index).toISOString()
      }
    ]
  }))
  const input = {
    conversations: [{ id: conversationId, turns } as unknown as ConversationRecord]
  } as IdeaGenerationInput
  const checks: Array<(result: unknown) => void> = []
  const prompts: string[] = []
  jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { prompt, validate: check }) => {
      prompts.push(prompt)
      checks.push(check as (result: unknown) => void)
      return { entries: [], conflicts: [] } as never
    })
  await extractSpecificationEvidence(input, 6_000)
  const overlapIndex = prompts.findIndex((prompt) => prompt.includes('"contextOnly":true'))
  expect(overlapIndex).toBeGreaterThan(0)
  expect(() =>
    checks[overlapIndex]({
      entries: [{ text: 'x', status: 'proposed', sources: ['S1'] }],
      conflicts: []
    })
  ).toThrow(generation.InvalidIdeaResponse)
  expect(() =>
    checks[overlapIndex]({
      entries: [{ text: 'x', status: 'accepted', sources: ['S1', 'S2'] }],
      conflicts: []
    })
  ).not.toThrow()
})

test('fails clearly when the staged ledger holds no human decisions', async () => {
  const input = {
    ...longDiscussion(1, 30_000),
    contextTokens: 16_000,
    idea: { title: 'Example', objective: 'Build it', findings: [], questions: [], revisions: [] }
  } as IdeaGenerationInput
  const request = jest.spyOn(generation, 'runIdeaPrompt').mockResolvedValue({
    entries: [{ text: 'Maybe', status: 'proposed', sources: ['S1'] }],
    conflicts: []
  } as never)
  await expect(generateSpecification(input)).rejects.toThrow('no human decisions')
  expect(request.mock.calls.every((call) => !call[2].final)).toBe(true)
})

function draftInput(revision = false): IdeaGenerationInput {
  return {
    ...longDiscussion(1, 10_000),
    idea: {
      title: 'Example',
      objective: 'Build it',
      findings: [],
      questions: [],
      revisions: revision
        ? [
            {
              content: {
                problem: 'Existing problem',
                intendedBehavior: 'Existing behavior',
                constraints: 'Existing constraint',
                nonGoals: 'Existing non-goal',
                requirements: Array.from({ length: 30 }, (_, index) => ({
                  id: randomUUID(),
                  text: `Requirement ${index}`
                }))
              }
            }
          ]
        : []
    }
  } as unknown as IdeaGenerationInput
}

const stagedDraft = {
  problem: 'Problem',
  intendedBehavior: 'Behavior',
  constraints: '',
  nonGoals: '',
  sources: ['S1'],
  requirements: [
    { existingId: null, text: 'Requirement', acceptanceCriteria: ['Criterion'], sources: ['S1'] }
  ]
}

test('halves the staged budget after the provider rejects the direct prompt size', async () => {
  const input = draftInput()
  const budget = specificationBudget(input)
  let direct = true
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { prompt, final }) => {
      if (direct) {
        direct = false
        throw new Error('Specification drafting: context_length_exceeded')
      }
      if (final) return stagedDraft as never
      const context = JSON.parse(prompt.split('\nContext:\n')[1]) as {
        messages: Array<{ source: string }>
      }
      return {
        entries: [{ text: 'Decision', status: 'accepted', sources: [context.messages[0].source] }],
        conflicts: []
      } as never
    })
  await generateSpecification(input)
  const staged = request.mock.calls.slice(1)
  expect(staged.length).toBeGreaterThan(1)
  expect(staged.every((call) => Buffer.byteLength(call[2].prompt) <= Math.floor(budget / 2))).toBe(
    true
  )
})

test('does not treat an output-token limit as an input overflow', async () => {
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockRejectedValue(new Error('Response exceeded maximum output tokens'))
  await expect(generateSpecification(draftInput())).rejects.toThrow('maximum output tokens')
  expect(request).toHaveBeenCalledTimes(1)
})

test('keeps the current specification and every requirement ID when redrafting in stages', async () => {
  const input = { ...draftInput(true), contextTokens: 16_000 } as IdeaGenerationInput
  jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockImplementation(async (_input, _schema, { prompt, final }) => {
      if (final && prompt.includes('"currentRequirements"')) return stagedDraft as never
      if (final) throw new Error('context_length_exceeded')
      return {
        entries: [{ text: 'Decision', status: 'accepted', sources: ['S1'] }],
        conflicts: []
      } as never
    })
  const request = jest.mocked(generation.runIdeaPrompt)
  await generateSpecification(input)
  const prompt = request.mock.calls.at(-1)![2].prompt
  expect(prompt).toContain('Existing constraint')
  for (const requirement of input.idea.revisions[0].content.requirements)
    expect(prompt).toContain(requirement.id)
})

test('retries invalid citations on the direct drafting path', async () => {
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockResolvedValue({ ...stagedDraft, sources: [], requirements: [] } as never)
  await generateSpecification({ ...draftInput(), contextTokens: 200_000 }).catch(() => {})
  const validate = request.mock.calls[0][2].validate as (result: unknown) => void
  const missing = { conversationId: randomUUID(), turnId: randomUUID(), messageId: randomUUID() }
  expect(() => validate({ sources: [missing], requirements: [] })).toThrow(
    generation.InvalidIdeaResponse
  )
})
