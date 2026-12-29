import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IdeaGenerationInput } from '../../../src/main/ideas/generateIdeaContent.ts'
import { generateSpecification } from '../../../src/main/ideas/generateSpecification.ts'
import type { ConversationRecord } from '../../../src/shared/conversations.ts'
import type { IdeaCriterion, IdeaRequirement } from '../../../src/shared/ideas/ideaEvidence.ts'
import { ideaDiscussionBytes } from '../../../src/shared/ideas/ideaDiscussionSize.ts'
import type { Idea, SpecificationContent } from '../../../src/shared/ideas/ideas.ts'
import { promptContext, startIdeaRuntime } from '../../support/ideaRuntime.ts'

interface ExtractionContext {
  messages: Array<{ source: string; text: string; contextOnly?: boolean }>
}

interface SectionContext {
  draft: { problem: string }
  currentRequirements: Array<{
    id: string
    text: string
    acceptanceCriteria: Array<{ id: string; text: string }>
  }>
  evidence: Array<{ kind?: string; text: string; status?: string; sources?: string[] }>
}

let checkout: string

beforeEach(async () => {
  checkout = await mkdtemp(join(tmpdir(), 'cubit-checkout-'))
  await writeFile(join(checkout, 'README.md'), 'Project')
})

afterEach(async () => {
  expect(readdirSync(checkout)).toEqual(['README.md'])
  expect(readFileSync(join(checkout, 'README.md'), 'utf8')).toBe('Project')
  await rm(checkout, { recursive: true, force: true })
})

/** An Idea with one human message in each Turn, for each of its chats. */
function ideaInput(chats: string[][], idea: Partial<Idea> = {}): IdeaGenerationInput {
  let minute = 0
  const conversations = chats.map((messages) => ({
    id: randomUUID(),
    turns: messages.map((content) => ({
      id: randomUUID(),
      status: 'completed',
      messages: [
        {
          id: randomUUID(),
          role: 'user',
          content,
          createdAt: new Date(2026, 0, 1, 0, minute++).toISOString()
        }
      ]
    }))
  })) as unknown as ConversationRecord[]
  return {
    idea: {
      title: 'Example',
      objective: 'Build it',
      findings: [],
      questions: [],
      revisions: [],
      ...idea
    },
    conversations,
    cwd: checkout,
    target: null
  } as unknown as IdeaGenerationInput
}

const isExtraction = (prompt: string): boolean => prompt.startsWith('Update decision evidence')
const isRetrieval = (prompt: string): boolean => prompt.startsWith('Collect decision evidence')
const isSection = (prompt: string): boolean => prompt.includes('arrives in parts')

const largest = (prompts: string[]): number =>
  Math.max(...prompts.map((prompt) => Buffer.byteLength(prompt)))

function draft(source: string, text = 'Requirement'): object {
  return {
    problem: 'Problem',
    intendedBehavior: 'Behavior',
    constraints: '',
    nonGoals: '',
    sources: [source],
    requirements: [
      {
        existingId: null,
        text,
        acceptanceCriteria: [{ existingId: null, text: 'Criterion', sources: [source] }],
        sources: [source]
      }
    ]
  }
}

/** Accepts one long decision for every new message part, so the evidence stays large. */
function extract(prompt: string, detail = ''): unknown {
  const { messages } = promptContext<ExtractionContext>(prompt)
  return {
    entries: messages
      .filter(({ contextOnly }) => !contextOnly)
      .map(({ source, text }) => ({
        text: `${text.slice(0, 40)} ${detail}`,
        status: 'accepted',
        sources: [source]
      })),
    conflicts: []
  }
}

/** Every source that a specification cites. */
function citations({
  sources,
  requirements
}: SpecificationContent): SpecificationContent['sources'] {
  return [
    ...sources,
    ...requirements.flatMap((requirement) => [
      ...requirement.sources,
      ...requirement.acceptanceCriteria.flatMap((criterion) => criterion.sources)
    ])
  ]
}

function expectOriginalSources(content: SpecificationContent, input: IdeaGenerationInput): void {
  const originals = new Set(
    input.conversations.flatMap(({ id, turns }) =>
      turns.flatMap((turn) => turn.messages.map((message) => `${id}/${turn.id}/${message.id}`))
    )
  )
  const cited = citations(content)
  expect(cited.length).toBeGreaterThan(0)
  for (const { conversationId, turnId, messageId } of cited)
    expect(originals).toContain(`${conversationId}/${turnId}/${messageId}`)
}

test.each([99_999, 100_000, 100_001])(
  'drafts from a discussion of %i UTF-8 bytes in bounded requests',
  async (size) => {
    const input = ideaInput([['é'.repeat(30_000)], ['a'.repeat(size - 60_000)]])
    expect(ideaDiscussionBytes(input.conversations)).toBe(size)
    const { connect, prompts } = startIdeaRuntime((prompt) =>
      isExtraction(prompt) ? extract(prompt) : draft('S2')
    )
    const content = await generateSpecification({ ...input, connect })
    expect(largest(prompts)).toBeLessThanOrEqual(90_000)
    expectOriginalSources(content, input)
  }
)

test('sends a discussion above 100 KB directly to a model that is known to hold it', async () => {
  const input = ideaInput([['a'.repeat(150_000)]])
  const [{ id: conversationId, turns }] = input.conversations
  const source = { conversationId, turnId: turns[0].id, messageId: turns[0].messages[0].id }
  const { connect, prompts } = startIdeaRuntime(() =>
    JSON.parse(JSON.stringify(draft('S1')).replaceAll('"S1"', JSON.stringify(source)))
  )
  await generateSpecification({ ...input, contextTokens: 200_000, connect })
  expect(prompts).toHaveLength(1)
})

test.each([
  ['small', 16_000, 24_000],
  ['unknown', undefined, 90_000]
])(
  'keeps every decision of a multi-megabyte, multi-chat discussion with a %s model',
  async (_name, contextTokens, limit) => {
    const chats = Array.from({ length: 4 }, (_, chat) =>
      Array.from({ length: 25 }, (_, index) => `Decision ${chat}-${index}: ${'日'.repeat(7_000)}`)
    )
    const input = ideaInput(chats)
    expect(ideaDiscussionBytes(input.conversations)).toBeGreaterThan(2_000_000)
    const { connect, prompts } = startIdeaRuntime((prompt) => {
      if (isExtraction(prompt)) {
        const { entries, conflicts } = extract(prompt, 'd'.repeat(1_500)) as {
          entries: Array<{ text: string }>
          conflicts: []
        }
        return { entries: entries.filter(({ text }) => text.startsWith('Decision')), conflicts }
      }
      const { evidence } = promptContext<SectionContext>(prompt)
      return draft(evidence.flatMap(({ sources }) => sources ?? [])[0])
    })
    const content = await generateSpecification({ ...input, contextTokens, connect })
    expect(largest(prompts)).toBeLessThanOrEqual(limit)
    const drafted = prompts
      .filter(isSection)
      .flatMap((prompt) => promptContext<SectionContext>(prompt).evidence.map(({ text }) => text))
      .join('\n')
    for (const [chat, messages] of chats.entries())
      for (const index of messages.keys()) expect(drafted).toContain(`Decision ${chat}-${index}:`)
    expect(content.requirements).toHaveLength(prompts.filter(isSection).length)
    expectOriginalSources(content, input)
  },
  60_000
)

/** Reads evidence files as an agent would, in its own working directory. */
function readEvidence(directory: string): { files: string[]; receipts: string[]; text: string } {
  const files = readdirSync(directory)
  const text = files.map((name) => readFileSync(join(directory, name), 'utf8')).join('\n')
  return {
    files,
    text,
    receipts: [...text.matchAll(/"receipt":"([^"]+)"/g)].map(([, receipt]) => receipt)
  }
}

test('lets a capable agent read a large discussion from files outside the checkout', async () => {
  const findingId = randomUUID()
  const questionId = randomUUID()
  const messages = Array.from(
    { length: 300 },
    (_, index) => `Message ${index} ${'x'.repeat(9_000)}`
  )
  const input = ideaInput([messages], {
    questions: [{ id: questionId, text: 'Which color?', blocking: true, answer: null }],
    findings: [{ id: findingId, text: 'Use SQLite', status: 'adopted', sources: [] }]
  })
  let evidence: ReturnType<typeof readEvidence> & { directory: string; sandbox: string }
  const { connect, prompts } = startIdeaRuntime(
    (prompt, { cwd, sandbox }) => {
      if (!isRetrieval(prompt)) {
        expect(cwd).toBe(checkout)
        return draft('S300')
      }
      evidence = { ...readEvidence(cwd), directory: cwd, sandbox }
      return {
        entries: [{ text: 'Decision', status: 'accepted', sources: ['S300'] }],
        receipts: evidence.receipts
      }
    },
    { automaticCompaction: true }
  )
  const content = await generateSpecification({ ...input, connect })

  expect(prompts).toHaveLength(2)
  expect(Buffer.byteLength(prompts[0])).toBeLessThan(5_000)
  const { directory, files, sandbox, text } = evidence!
  expect(sandbox).toBe('read-only')
  expect(directory).not.toContain(checkout)
  expect(files).toContain('manifest.json')
  for (const [index] of messages.entries()) expect(text).toContain(`"Message ${index} `)
  expect(text.split('x'.repeat(100)).length).toBeGreaterThan(300 * 80)
  expect(text).toContain(findingId)
  expect(text).toContain(questionId)
  expect(existsSync(directory)).toBe(false)
  expectOriginalSources(content, input)
})

test('reads in chunks when an agent did not read every file', async () => {
  const input = ideaInput([['a'.repeat(120_000)]])
  const { connect, prompts } = startIdeaRuntime(
    (prompt, { cwd }) => {
      if (isRetrieval(prompt))
        return {
          entries: [{ text: 'Decision', status: 'accepted', sources: ['S1'] }],
          receipts: readEvidence(cwd).receipts.slice(1)
        }
      return isExtraction(prompt) ? extract(prompt) : draft('S1')
    },
    { automaticCompaction: true }
  )
  await generateSpecification({ ...input, connect })
  expect(prompts.filter(isRetrieval)).toHaveLength(1)
  expect(prompts.filter(isExtraction).length).toBeGreaterThan(1)
})

test('does not ask again in chunks after a usage limit stops retrieval', async () => {
  const input = ideaInput([['a'.repeat(120_000)]])
  const { connect, prompts } = startIdeaRuntime(
    () => {
      throw new Error('Usage limit reached')
    },
    { automaticCompaction: true }
  )
  await expect(generateSpecification({ ...input, connect })).rejects.toThrow('Usage limit reached')
  expect(prompts).toHaveLength(1)
})

test('halves requests again while a model of unknown size rejects them', async () => {
  const input = ideaInput([['a'.repeat(120_000)]])
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    if (Buffer.byteLength(prompt) > 30_000) throw new Error('context_length_exceeded')
    return isExtraction(prompt) ? extract(prompt) : draft('S1')
  })
  await generateSpecification({ ...input, connect })
  expect(prompts.filter((prompt) => Buffer.byteLength(prompt) > 30_000)).toHaveLength(2)
})

describe('drafting in sections', () => {
  const criterion = (text: string): IdeaCriterion => ({
    id: randomUUID(),
    number: 1,
    text,
    sources: []
  })
  const requirement = (number: number, text: string): IdeaRequirement => ({
    id: randomUUID(),
    number,
    text,
    acceptanceCriteria: [{ ...criterion(`Criterion of ${text}`), number }],
    sources: [],
    decisionIds: [],
    questionIds: []
  })

  function redraft(answer: string): {
    input: IdeaGenerationInput
    saved: IdeaRequirement[]
  } {
    const saved = [requirement(1, 'Kept'), requirement(2, 'Changed'), requirement(3, 'Withdrawn')]
    const input = ideaInput([[`Human words ${'a'.repeat(30_000)}`]], {
      questions: [{ id: randomUUID(), text: 'Question', blocking: false, answer }],
      revisions: [
        {
          content: {
            problem: 'Saved problem',
            intendedBehavior: 'Saved behavior',
            constraints: '',
            nonGoals: '',
            requirements: saved
          }
        }
      ] as unknown as Idea['revisions']
    })
    return { input: { ...input, contextTokens: 16_000 }, saved }
  }

  test('changes only the requirements that a part names and delivers long answers whole', async () => {
    const answer = Array.from({ length: 4_000 }, (_, index) => `word${index}`).join(' ')
    const { input, saved } = redraft(answer)
    const { connect, prompts } = startIdeaRuntime((prompt) => {
      if (isExtraction(prompt)) return extract(prompt)
      const { evidence, currentRequirements } = promptContext<SectionContext>(prompt)
      const source = evidence.flatMap(({ sources }) => sources ?? [])[0]
      const changed = currentRequirements.find(({ text }) => text === 'Changed')
      const base = { ...draft('S1'), sources: [], requirements: [] }
      if (!source || !changed) return base
      return {
        ...base,
        requirements: [
          {
            existingId: changed.id,
            text: 'Changed by a human',
            acceptanceCriteria: [
              { existingId: changed.acceptanceCriteria[0].id, text: 'Same', sources: [source] }
            ],
            sources: [source]
          }
        ],
        removedRequirementIds: [saved[2].id]
      }
    })
    const content = await generateSpecification({ ...input, connect })

    const sections = prompts.filter(isSection)
    expect(sections.length).toBeGreaterThan(1)
    const parts = sections.flatMap((prompt) => promptContext<SectionContext>(prompt).evidence)
    const question = parts.filter(({ kind }) => kind === 'question')
    expect(question.map(({ text }) => text).join('')).toBe(`Question\nAnswer: ${answer}`)
    expect(parts.map(({ text }) => text)).toEqual(
      expect.arrayContaining(['Saved problem', 'Saved behavior'])
    )
    expect(promptContext<SectionContext>(sections[1]).draft.problem).toBe('Problem')
    expect(
      content.requirements.map(({ id, number, text, acceptanceCriteria }) => ({
        id,
        number,
        text,
        criterion: acceptanceCriteria[0].id
      }))
    ).toEqual([
      { ...summary(saved[0]), text: 'Kept' },
      { ...summary(saved[1]), text: 'Changed by a human' }
    ])
  })

  function summary({ id, number, acceptanceCriteria }: IdeaRequirement): {
    id: string
    number: number
    criterion: string
  } {
    return { id, number, criterion: acceptanceCriteria[0].id }
  }

  test('returns nothing when a later part stays incomplete', async () => {
    const { input } = redraft('b'.repeat(40_000))
    const before = structuredClone(input.idea)
    let sections = 0
    const { connect } = startIdeaRuntime((prompt) => {
      if (isExtraction(prompt)) return extract(prompt)
      return sections++ ? { problem: 'Cut off' } : { ...draft('S1'), sources: [], requirements: [] }
    })
    await expect(generateSpecification({ ...input, connect })).rejects.toThrow(
      'Invalid response after 3 attempts'
    )
    expect(input.idea).toEqual(before)
  })
})
