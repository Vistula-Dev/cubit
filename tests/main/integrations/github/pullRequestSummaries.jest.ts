import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generatePullRequestSummaries } from '../../../../src/main/integrations/github/generatePullRequestSummaries.ts'
import type { CodexProcess } from '../../../../src/main/providers/codex/CodexProcess.ts'
import type { PullRequestSummaryInput } from '../../../../src/main/integrations/github/pullRequestDescription.ts'
import { startFakeCodex } from '../../../support/startFakeCodex.ts'

test.each([false, true])(
  'PR summaries use read-only evidence and validate model output (invalid=%s)',
  async (invalid) => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-pr-summary-test-'))
    const children: CodexProcess[] = []
    try {
      const input: PullRequestSummaryInput = {
        projectId: randomUUID(),
        target: { providerId: 'codex', modelId: 'test-model', effort: null },
        workItemName: 'Due dates',
        workItemDescription: 'Original Work Item',
        implementation: 'Long implementation progress and final behavior.',
        review: '## Compliance\nPass.\n## Fulfillment\nMidnight issue fixed.'
      }
      const result = generatePullRequestSummaries(input, directory, async () => {
        const process = startFakeCodex('pullRequestSummaries', directory, {
          env: { ...global.process.env, ...(invalid && { INVALID_SUMMARIES: '1' }) }
        })
        children.push(process)
        return { process }
      })
      if (invalid) await expect(result).rejects.toThrow('invalid PR summaries')
      else
        await expect(result).resolves.toEqual({
          implementation: 'Added due dates and task highlighting.',
          review: 'Reviewed standards and requirements; fixed the midnight refresh issue.'
        })
    } finally {
      await Promise.all(children.map((child) => child.stop()))
      await rm(directory, { recursive: true, force: true })
    }
  }
)
