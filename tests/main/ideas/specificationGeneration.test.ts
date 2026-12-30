import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IdeaGenerationInput } from '../../../src/main/ideas/generateIdeaContent.ts'
import { ActiveGeneration } from '../../../src/main/ideas/ActiveGeneration.ts'
import { generateSpecification } from '../../../src/main/ideas/generateSpecification.ts'
import type { ConversationRecord } from '../../../src/shared/conversations.ts'
import type { IdeaRequirement } from '../../../src/shared/ideas/ideaEvidence.ts'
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
  moreRequirementsFollow: boolean
  evidence: Array<{
    applied?: true
    kind?: string
    text: string
    status?: string
    sources?: string[]
  }>
}

let checkout: string

beforeEach(async () => {
  checkout = await mkdtemp(join(tmpdir(), 'cubit-checkout-'))
  await writeFile(join(checkout, 'README.md'), 'Project')
})

afterEach(async () => {
  assert.deepEqual(readdirSync(checkout), ['README.md'])
  assert.equal(readFileSync(join(checkout, 'README.md'), 'utf8'), 'Project')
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
  assert.ok(cited.length)
  for (const { conversationId, turnId, messageId } of cited)
    assert.ok(originals.has(`${conversationId}/${turnId}/${messageId}`))
}

for (const size of [99_999, 100_000, 100_001])
  test(`drafts from a discussion of ${size} UTF-8 bytes in bounded requests`, async () => {
    const input = ideaInput([['é'.repeat(30_000)], ['a'.repeat(size - 60_000)]])
    assert.equal(ideaDiscussionBytes(input.conversations), size)
    const { connect, prompts } = startIdeaRuntime((prompt) =>
      isExtraction(prompt) ? extract(prompt) : draft('S2')
    )
    const content = await generateSpecification({ ...input, connect })
    assert.ok(largest(prompts) <= 90_000)
    expectOriginalSources(content, input)
  })

test('sends a discussion above 100 KB directly to a model that is known to hold it', async () => {
  const input = ideaInput([['a'.repeat(150_000)]])
  const [{ id: conversationId, turns }] = input.conversations
  const source = { conversationId, turnId: turns[0].id, messageId: turns[0].messages[0].id }
  const { connect, prompts } = startIdeaRuntime(() =>
    JSON.parse(JSON.stringify(draft('S1')).replaceAll('"S1"', JSON.stringify(source)))
  )
  await generateSpecification({ ...input, contextTokens: 200_000, connect })
  assert.equal(prompts.length, 1)
})

for (const [name, contextTokens, limit] of [
  ['small', 16_000, 24_000],
  ['unknown', undefined, 90_000]
] as const)
  test(`keeps every decision of a multi-megabyte, multi-chat discussion with a ${name} model`, async () => {
    const chats = Array.from({ length: 4 }, (_, chat) =>
      Array.from({ length: 25 }, (_, index) => `Decision ${chat}-${index}: ${'日'.repeat(7_000)}`)
    )
    const input = ideaInput(chats)
    assert.ok(ideaDiscussionBytes(input.conversations) > 2_000_000)
    const { connect, prompts } = startIdeaRuntime((prompt) => {
      if (isExtraction(prompt)) {
        const { entries, conflicts } = extract(prompt, 'd'.repeat(1_500)) as {
          entries: Array<{ text: string }>
          conflicts: []
        }
        return { entries: entries.filter(({ text }) => text.startsWith('Decision')), conflicts }
      }
      const { evidence, moreRequirementsFollow } = promptContext<SectionContext>(prompt)
      const section = draft(evidence.flatMap(({ sources }) => sources ?? [])[0])
      return moreRequirementsFollow ? { ...section, requirements: [] } : section
    })
    const content = await generateSpecification({ ...input, contextTokens, connect })
    assert.ok(largest(prompts) <= limit)
    const drafted = prompts
      .filter(isSection)
      .flatMap((prompt) => promptContext<SectionContext>(prompt).evidence.map(({ text }) => text))
      .join('\n')
    for (const [chat, messages] of chats.entries())
      for (const index of messages.keys()) assert.ok(drafted.includes(`Decision ${chat}-${index}:`))
    assert.ok(content.requirements.length > 1)
    expectOriginalSources(content, input)
  })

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
        assert.equal(cwd, checkout)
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

  assert.equal(prompts.length, 2)
  assert.ok(Buffer.byteLength(prompts[0]) < 5_000)
  const { directory, files, sandbox, text } = evidence!
  assert.equal(sandbox, 'read-only')
  assert.ok(!directory.startsWith(checkout))
  assert.ok(files.includes('manifest.json'))
  for (const [index] of messages.entries()) assert.ok(text.includes(`"Message ${index} `))
  assert.equal(text.match(/x{2,}/g)?.join('').length, 300 * 9_000)
  assert.ok(text.includes(findingId))
  assert.ok(text.includes(questionId))
  assert.equal(existsSync(directory), false)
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
  assert.equal(prompts.filter(isRetrieval).length, 1)
  assert.ok(prompts.filter(isExtraction).length > 1)
})

test('does not ask again in chunks after a usage limit stops retrieval', async () => {
  const input = ideaInput([['a'.repeat(120_000)]])
  const { connect, prompts } = startIdeaRuntime(
    () => {
      throw new Error('Usage limit reached')
    },
    { automaticCompaction: true }
  )
  await assert.rejects(generateSpecification({ ...input, connect }), /Usage limit reached/)
  assert.equal(prompts.length, 1)
})

test('halves requests again while a model of unknown size rejects them', async () => {
  const input = ideaInput([['a'.repeat(120_000)]])
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    if (Buffer.byteLength(prompt) > 30_000) throw new Error('context_length_exceeded')
    return isExtraction(prompt) ? extract(prompt) : draft('S1')
  })
  await generateSpecification({ ...input, connect })
  assert.equal(prompts.filter((prompt) => Buffer.byteLength(prompt) > 30_000).length, 2)
})

test('keeps halving after a chunk whose number looks like an HTTP status', async () => {
  const input = ideaInput([Array.from({ length: 2_600 }, () => 'a'.repeat(2_500))])
  let rejected = false
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    if (!isExtraction(prompt)) return draft('S1')
    if (prompts.length === 429 && !rejected) {
      rejected = true
      throw new Error('context_length_exceeded')
    }
    const first = promptContext<ExtractionContext>(prompt).messages[0].source === 'S1'
    return first ? extract(prompt) : { entries: [], conflicts: [] }
  })
  await generateSpecification({ ...input, contextTokens: 12_000, connect })
  assert.ok(rejected)
})

test('reads in chunks when an agent returns no evidence', async () => {
  const input = ideaInput([['a'.repeat(120_000)]])
  const { connect, prompts } = startIdeaRuntime(
    (prompt, { cwd }) => {
      if (isRetrieval(prompt)) return { entries: [], receipts: readEvidence(cwd).receipts }
      return isExtraction(prompt) ? extract(prompt) : draft('S1')
    },
    { automaticCompaction: true }
  )
  await generateSpecification({ ...input, connect })
  assert.ok(prompts.some(isExtraction))
})

test('stops without falling back when retrieval is cancelled, and deletes its files', async () => {
  const active = new ActiveGeneration(randomUUID())
  let directory = ''
  const { connect, prompts } = startIdeaRuntime(
    (_prompt, { cwd }) => {
      directory = cwd
      assert.ok(existsSync(join(cwd, 'manifest.json')))
      void active.cancel()
      return {}
    },
    { automaticCompaction: true }
  )
  const input = ideaInput([['a'.repeat(120_000)]])
  await assert.rejects(generateSpecification({ ...input, connect, active }), /cancelled/)
  assert.equal(prompts.length, 1)
  assert.equal(existsSync(directory), false)
})

function requirement(number: number, text: string): IdeaRequirement {
  return {
    id: randomUUID(),
    number,
    text,
    acceptanceCriteria: [{ id: randomUUID(), number, text: `Criterion ${number}`, sources: [] }],
    sources: [],
    decisionIds: [],
    questionIds: []
  }
}

/** An Idea with a saved specification whose evidence needs several parts on a small model. */
function savedIdea(requirements: IdeaRequirement[], answer: string): IdeaGenerationInput {
  const input = ideaInput([[`Human words ${'a'.repeat(30_000)}`]], {
    questions: [{ id: randomUUID(), text: 'Question', blocking: false, answer }],
    revisions: [
      {
        content: {
          problem: 'Saved problem',
          intendedBehavior: 'Saved behavior',
          constraints: '',
          nonGoals: '',
          requirements
        }
      }
    ] as unknown as Idea['revisions']
  })
  return { ...input, contextTokens: 16_000 }
}

const unchanged = { ...draft('S1'), sources: [], requirements: [] }

test('delivers long records whole and changes only the requirements that a part names', async () => {
  // Together the requirements need several requests, and the last ones are changed.
  const saved = Array.from({ length: 60 }, (_, index) =>
    requirement(index + 1, `Requirement ${index + 1} ${'r'.repeat(200)}`)
  )
  const changedId = saved[58].id
  const removedId = saved[59].id
  const answer = Array.from({ length: 4_000 }, (_, index) => `word${index}`).join(' ')
  const input = savedIdea(saved, answer)
  let done = false
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    if (isExtraction(prompt)) return extract(prompt)
    const { evidence, currentRequirements } = promptContext<SectionContext>(prompt)
    const source = evidence.flatMap(({ sources }) => sources ?? [])[0]
    const changed = currentRequirements.find(({ id }) => id === changedId)
    if (!source || !changed || done) return unchanged
    done = true
    return {
      ...unchanged,
      requirements: [
        {
          existingId: changedId,
          text: 'Changed by a human',
          acceptanceCriteria: [
            { existingId: changed.acceptanceCriteria[0].id, text: 'Same', sources: [source] }
          ],
          sources: [source]
        }
      ],
      removedRequirementIds: [removedId]
    }
  })
  const content = await generateSpecification({ ...input, connect })

  assert.ok(largest(prompts) <= 24_000)
  const contexts = prompts.filter(isSection).map((prompt) => promptContext<SectionContext>(prompt))
  const evidence = contexts
    .filter(({ moreRequirementsFollow }) => !moreRequirementsFollow)
    .flatMap((context) => context.evidence)
  const question = evidence.filter(({ kind }) => kind === 'question')
  assert.equal(question.map(({ text }) => text).join(''), `Question\nAnswer: ${answer}`)
  assert.ok(evidence.some(({ text }) => text === 'Saved problem'))
  assert.equal(contexts[1].draft.problem, 'Problem')
  assert.deepEqual(
    content.requirements.map(({ id, number, text, acceptanceCriteria }) => [
      id,
      number,
      text,
      acceptanceCriteria[0].id
    ]),
    saved
      .slice(0, 59)
      .map(({ id, number, text, acceptanceCriteria }) => [
        id,
        number,
        id === changedId ? 'Changed by a human' : text,
        acceptanceCriteria[0].id
      ])
  )
})

test('shows a later part every requirement drafted from earlier parts', async () => {
  const messages = Array.from({ length: 60 }, (_, index) => `Decision ${index} ${'a'.repeat(900)}`)
  const { connect, prompts } = startIdeaRuntime((prompt) => {
    if (isExtraction(prompt)) return extract(prompt, 'd'.repeat(900))
    const { evidence, moreRequirementsFollow } = promptContext<SectionContext>(prompt)
    if (moreRequirementsFollow) return unchanged
    const labels = [...new Set(evidence.flatMap(({ sources }) => sources ?? []))]
    return {
      ...unchanged,
      requirements: labels.map((label) => ({
        existingId: null,
        text: `${label} ${'r'.repeat(300)}`,
        acceptanceCriteria: [{ existingId: null, text: 'Criterion', sources: [label] }],
        sources: [label]
      }))
    }
  })
  await generateSpecification({ ...ideaInput([messages]), contextTokens: 16_000, connect })

  let shown: string[] = []
  let drafted = 0
  let paged = false
  for (const prompt of prompts.filter(isSection)) {
    const context = promptContext<SectionContext>(prompt)
    shown.push(...context.currentRequirements.map(({ id }) => id))
    paged ||= context.moreRequirementsFollow
    if (context.moreRequirementsFollow) continue
    assert.equal(new Set(shown).size, drafted)
    drafted += new Set(context.evidence.flatMap(({ sources }) => sources ?? [])).size
    shown = []
  }
  assert.ok(paged)
})

test('returns nothing when a later part stays incomplete', async () => {
  const input = savedIdea([requirement(1, 'Kept')], 'b'.repeat(40_000))
  const before = structuredClone(input.idea)
  let sections = 0
  const { connect } = startIdeaRuntime((prompt) => {
    if (isExtraction(prompt)) return extract(prompt)
    return sections++ ? { problem: 'Cut off' } : unchanged
  })
  await assert.rejects(
    generateSpecification({ ...input, connect }),
    /Invalid response after 3 attempts/
  )
  assert.deepEqual(input.idea, before)
})
