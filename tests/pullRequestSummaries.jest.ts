import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generatePullRequestSummaries } from '../src/main/integrations/github/generatePullRequestSummaries.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import type { PullRequestSummaryInput } from '../src/main/integrations/github/pullRequestDescription.ts'

test.each([false, true])(
  'PR summaries use read-only evidence and validate model output (invalid=%s)',
  async (invalid) => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-pr-summary-test-'))
    const children: OwnedProcess[] = []
    const runtime = String.raw`
const fs = require('node:fs');
const rl = require('node:readline').createInterface({ input: process.stdin });
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
rl.on('line', line => {
  const request = JSON.parse(line);
  if (request.method === 'thread/start') send({ id: request.id, result: { thread: { id: 'summary-thread' } } });
  if (request.method === 'turn/start') {
    if (request.params.sandboxPolicy.type !== 'readOnly') throw Error('Summary generation must be read-only');
    const prompt = request.params.input.find(item => item.type === 'text').text;
    const context = JSON.parse(fs.readFileSync(JSON.parse(prompt.match(/evidence at (".*?")/)[1]), 'utf8'));
    if (context.workItemDescription !== 'Original Work Item' || !context.review.includes('Compliance')) throw Error('Missing source evidence');
    const text = ${invalid ? "'not valid JSON'" : "JSON.stringify({ implementation: 'Added due dates and task highlighting.', review: 'Reviewed standards and requirements; fixed the midnight refresh issue.' })"};
    send({ id: request.id, result: { turn: { id: 'summary-turn', status: 'inProgress' } } });
    send({ method: 'item/completed', params: { threadId: 'summary-thread', turnId: 'summary-turn', item: { type: 'agentMessage', id: 'result', phase: 'final_answer', text } } });
    send({ method: 'turn/completed', params: { threadId: 'summary-thread', turn: { id: 'summary-turn', status: 'completed' } } });
  }
});`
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
        const process = new OwnedProcess(
          global.process.execPath,
          ['-e', runtime],
          global.process.env,
          directory,
          true,
          () => {}
        )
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
