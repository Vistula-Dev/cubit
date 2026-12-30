import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { reportUnexpectedError } from '../UserFacingError.ts'
import {
  discussionMessages,
  ideaPrompt,
  IdeaRequestError,
  InvalidIdeaResponse,
  runIdeaPrompt,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import { ideaRecords } from './ideaRecords.ts'
import {
  evidenceEntrySchema,
  fragments,
  jsonBytes,
  qualifyEntries,
  sourceKey,
  sourceLabels,
  type SpecificationEvidence
} from './specificationEvidence.ts'

// Runtimes shorten what a tool prints beyond about 10,000 tokens, so an agent can read a file at once.
const evidenceFileBytes = 24_000

const retrievalSchema = z
  .object({
    entries: z.array(evidenceEntrySchema).max(1000),
    receipts: z.array(z.string().max(100)).max(100_000)
  })
  .strict()

const instructions =
  'Start with manifest.json, then read every listed file completely and in order, a few at a time. Message files hold the whole discussion, oldest first, one JSON object per line; long messages continue on following lines as numbered parts. Idea files hold its saved objective, decisions, questions and current specification for reference. Return concise entries for everything that a specification needs. Later human corrections replace earlier decisions. Assistant proposals are not human decisions. Preserve partial agreement, and report open matters and contradictions that the human did not settle as unresolved. Cite the source labels of messages exactly. The last line of every message file holds a receipt: return all receipts, which proves that you read each file to its end.'

interface EvidenceFiles {
  receipts: string[]
  sources: SpecificationEvidence['sources']
  roles: Parameters<typeof qualifyEntries>[1]
}

/** Groups records into JSON Lines files of a size that an agent can read at once. */
function pages(records: readonly object[]): string[] {
  const files: string[][] = []
  let bytes = Infinity
  for (const record of records) {
    const size = jsonBytes(record) + 1
    if (bytes + size > evidenceFileBytes) {
      files.push([])
      bytes = 0
    }
    files.at(-1)!.push(JSON.stringify(record))
    bytes += size
  }
  return files.map((lines) => `${lines.join('\n')}\n`)
}

/** Writes only the records of this Idea, with a manifest whose size does not grow with them. */
async function writeEvidence(
  directory: string,
  { idea, conversations }: IdeaGenerationInput
): Promise<EvidenceFiles> {
  const messages = discussionMessages(conversations)
  const sources = messages.map(({ source }) => source)
  const labels = sourceLabels(sources)
  const revision = idea.revisions.at(-1)
  const messageFiles = pages(
    fragments(messages).map((message) => ({
      ...message,
      source: labels.get(sourceKey(message.source))
    }))
  )
  const ideaFiles = pages([
    ...fragments(ideaRecords(idea, labels)),
    ...(revision?.content.requirements ?? []).flatMap(({ id, text, acceptanceCriteria }) =>
      fragments([
        { kind: 'requirement', id, text },
        ...acceptanceCriteria.map((criterion) => ({
          kind: 'criterion',
          id: criterion.id,
          requirementId: id,
          text: criterion.text
        }))
      ])
    )
  ])
  const receipts = messageFiles.map(() => randomUUID().slice(0, 8))
  const write = (name: string, text: string): Promise<void> =>
    writeFile(join(directory, name), text, { mode: 0o600 })
  await write(
    'manifest.json',
    JSON.stringify(
      {
        title: idea.title,
        revision: revision ? { id: revision.id, number: revision.number } : null,
        messageCount: messages.length,
        ideaFiles: { count: ideaFiles.length, first: 'idea-1.jsonl' },
        messageFiles: { count: messageFiles.length, first: 'messages-1.jsonl' }
      },
      null,
      2
    )
  )
  for (const [index, text] of ideaFiles.entries()) await write(`idea-${index + 1}.jsonl`, text)
  for (const [index, text] of messageFiles.entries())
    await write(
      `messages-${index + 1}.jsonl`,
      `${text}${JSON.stringify({ receipt: receipts[index] })}\n`
    )
  return { receipts, sources, roles: messages }
}

/**
 * Has one agent read the discussion from files at its own pace, outside the Project checkout.
 * Returns null if its runtime cannot do that or it did not read everything, so that the caller
 * reads the discussion in chunks instead.
 */
export async function retrieveSpecificationEvidence(
  input: IdeaGenerationInput
): Promise<SpecificationEvidence | null> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-idea-'))
  try {
    const { receipts, sources, roles } = await writeEvidence(directory, input)
    const { entries } = await runIdeaPrompt(input, retrievalSchema, {
      prompt: ideaPrompt(retrievalSchema, 'Collect decision evidence', instructions, {
        manifest: 'manifest.json'
      }),
      stage: 'Evidence retrieval',
      retrievalDirectory: directory,
      validate: (response) => {
        const returned = new Set(response.receipts)
        if (receipts.some((receipt) => !returned.has(receipt)))
          throw new InvalidIdeaResponse('Not every message file was read.')
        if (!response.entries.length) throw new InvalidIdeaResponse('No evidence was returned.')
        const labels = new Set(sourceLabels(sources).values())
        if (response.entries.some((entry) => entry.sources.some((source) => !labels.has(source))))
          throw new InvalidIdeaResponse('An entry cites a message that does not exist.')
      }
    })
    return { entries: qualifyEntries(entries, roles), sources }
  } catch (error) {
    input.active?.assertActive()
    // Reading in chunks would only meet the same refusal again.
    if (error instanceof IdeaRequestError && ['quota', 'authentication'].includes(error.kind))
      throw error
    return null
  } finally {
    // On Windows the directory stays busy until the agent's process has ended.
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(
      reportUnexpectedError
    )
  }
}
