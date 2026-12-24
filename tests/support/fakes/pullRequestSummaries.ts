import { readFileSync } from 'node:fs'
import { serveFakeCodex } from '../fakeCodex.ts'

const summaries = {
  implementation: 'Added due dates and task highlighting.',
  review: 'Reviewed standards and requirements; fixed the midnight refresh issue.'
}

serveFakeCodex({
  startThread({ ephemeral }) {
    if (ephemeral !== true) throw new Error('Summary generation must not stay in Codex history')
  },
  runTurn(turn) {
    if (turn.params.sandboxPolicy.type !== 'readOnly')
      throw new Error('Summary generation must be read-only')
    if (!turn.prompt.includes('Markdown without HTML tags'))
      throw new Error('Summary generation must request Markdown only')
    const evidencePath = JSON.parse(turn.prompt.match(/evidence at (".*?")/)![1])
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8'))
    if (
      evidence.workItemDescription !== 'Original Work Item' ||
      !evidence.review.includes('Compliance')
    )
      throw new Error('Missing source evidence')
    turn.answer(process.env.INVALID_SUMMARIES ? 'not valid JSON' : JSON.stringify(summaries), {
      phase: 'final_answer'
    })
    turn.finish()
  }
})
