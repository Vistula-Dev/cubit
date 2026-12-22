import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { runDifficultyEstimate } from '../../src/main/conversations/difficultyEstimate.ts'
import { startFakeCodex } from '../support/startFakeCodex.ts'

const input = {
  model: 'local-model',
  port: 41234,
  provider: 'ollama' as const,
  runId: 'run-1',
  workItemDescription: 'Use Codex tools to inspect relevant repository files.',
  workItemId: 'work-item-1'
}

test('runs inspect and estimate turns through Codex and records relevant repository tool calls', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  const child = startFakeCodex('difficultyEstimate', repository)
  try {
    const result = await runDifficultyEstimate(
      child,
      { ...input, cwd: repository, workItemName: 'Change the proposal generator' },
      new AbortController().signal
    )

    assert.equal(result.estimate.difficulty, 'medium')
    assert.deepEqual(
      result.toolCalls.flatMap(({ commandActions }) => commandActions.map(({ type }) => type)),
      ['unknown', 'unknown']
    )
    assert.equal(
      result.toolCalls[1].commandActions.some(
        (action) => action.type === 'unknown' && action.command === 'cat README.md'
      ),
      true
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('rejects a proposal when the model does not inspect the repository', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  const child = startFakeCodex('difficultyEstimate', repository)
  try {
    await assert.rejects(
      runDifficultyEstimate(
        child,
        { ...input, cwd: repository, workItemName: 'Skip repository tools' },
        new AbortController().signal
      ),
      /did not list repository files/
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('estimates after only listing files when the repository has no tracked files', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  await promisify(execFile)('git', ['init', '--quiet'], { cwd: repository })
  const child = startFakeCodex('difficultyEstimate', repository)
  try {
    const result = await runDifficultyEstimate(
      child,
      { ...input, cwd: repository, workItemName: 'Empty repository' },
      new AbortController().signal
    )
    assert.equal(result.estimate.difficulty, 'medium')
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('declines POSIX reads outside the repository', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  const child = startFakeCodex('difficultyEstimate', repository)
  try {
    await assert.rejects(
      runDifficultyEstimate(
        child,
        { ...input, cwd: repository, workItemName: 'Escape repository' },
        new AbortController().signal
      ),
      /did not complete/
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('declines PowerShell provider reads outside the repository', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  const child = startFakeCodex('difficultyEstimate', repository)
  try {
    await assert.rejects(
      runDifficultyEstimate(
        child,
        { ...input, cwd: repository, workItemName: 'Read environment' },
        new AbortController().signal
      ),
      /did not complete/
    )
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})
