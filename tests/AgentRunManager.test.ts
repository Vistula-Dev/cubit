import assert from 'node:assert/strict'
import test from 'node:test'
import { AgentRunManager } from '../src/main/agents/AgentRunManager.ts'
import type { AgentRunSnapshot } from '../src/main/agents/AgentRun.ts'

test('keeps a detached run and its result after its listener leaves', async () => {
  const manager = new AgentRunManager<string, 'difficulty_estimate'>()
  const events: AgentRunSnapshot<string, 'difficulty_estimate'>[] = []
  let complete!: (result: string) => void
  const result = new Promise<string>((resolve) => {
    complete = resolve
  })
  const unsubscribe = manager.subscribe((event) => events.push(event))
  const run = manager.start('difficulty_estimate', 'run-1', 'work-item-1', () => result)

  assert.equal(events[0]?.status, 'running')
  unsubscribe()
  complete('proposal')
  await run.done

  assert.deepEqual(manager.latest('work-item-1'), {
    kind: 'difficulty_estimate',
    runId: 'run-1',
    workItemId: 'work-item-1',
    status: 'completed',
    result: 'proposal'
  })
  assert.equal(events.length, 1)
})

test('allows only one active run application-wide and cancels it by ID', async () => {
  const manager = new AgentRunManager<string, 'difficulty_estimate' | 'implementation_plan'>()
  let signal: AbortSignal | undefined
  const run = manager.start('difficulty_estimate', 'run-1', 'work-item-1', (runSignal) => {
    signal = runSignal
    return new Promise(() => {})
  })

  assert.throws(
    () => manager.start('implementation_plan', 'run-2', 'work-item-2', async () => 'proposal'),
    /already active/
  )
  manager.cancel('another-run')
  assert.equal(signal?.aborted, false)
  manager.cancel('run-1')

  assert.equal(signal?.aborted, true)
  assert.equal((await run.done).status, 'interrupted')
  assert.equal(manager.latest('work-item-1')?.status, 'interrupted')
  manager.discard('work-item-1')
  assert.equal(manager.latest('work-item-1'), null)
})

test('retains a concise executor failure for the user', async () => {
  const manager = new AgentRunManager<string, 'implementation_plan'>()
  const run = manager.start(
    'implementation_plan',
    'run-1',
    'work-item-1',
    async () => {
      throw new Error(`Specific provider failure.\n${'x'.repeat(400)}`)
    },
    'Implementation plan generation failed.'
  )
  const result = await run.done

  assert.equal(result.status, 'failed')
  if (result.status === 'failed') {
    assert.match(result.message, /^Specific provider failure\. x+$/)
    assert.equal(result.message.length, 300)
  }
})

test('discards an active run without recording a cancellation event', async () => {
  const manager = new AgentRunManager<string, 'implementation_plan'>()
  const events: AgentRunSnapshot<string, 'implementation_plan'>[] = []
  manager.subscribe((event) => events.push(event))
  const run = manager.start(
    'implementation_plan',
    'run-1',
    'work-item-1',
    () => new Promise(() => {})
  )

  manager.discard('work-item-1')

  assert.equal((await run.done).status, 'interrupted')
  assert.deepEqual(
    events.map(({ status }) => status),
    ['running']
  )
  assert.equal(manager.latest('work-item-1'), null)
})
