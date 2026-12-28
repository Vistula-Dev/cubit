import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { runDifficultyEstimate } from '../../../src/main/conversations/difficultyEstimate.ts'
import { readOnlyRunMessageSchema } from '../../../src/main/providers/runtimeMessages.ts'
import { startFakeCodex } from '../../support/startFakeCodex.ts'

const input = {
  model: 'estimator',
  provider: 'codex' as const,
  runId: 'run-1',
  workItemDescription: 'Use Codex tools to inspect relevant repository files.',
  workItemId: 'work-item-1'
}

const git = promisify(execFile)

async function checkEstimate(
  workItemName: string,
  expectedTurns: number,
  expectedError?: RegExp
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-codex-proposal-'))
  const repository = join(directory, 'repo')
  try {
    await mkdir(repository)
    await git('git', ['init', '--quiet'], { cwd: repository })
    if (workItemName !== 'Empty repository') {
      await writeFile(join(repository, 'README.md'), '# Example repository\n')
      await writeFile(join(repository, 'Project overview.md'), 'Example project\n')
      await git('git', ['add', '--', 'README.md', 'Project overview.md'], { cwd: repository })
    }
    if (workItemName.includes('Outside read') || workItemName.includes('Linked read'))
      await writeFile(join(directory, 'outside.md'), 'Outside the repository\n')
    if (workItemName.includes('Linked read'))
      await symlink(directory, join(repository, 'external'), 'junction')

    const child = startFakeCodex('difficultyEstimate', repository)
    try {
      let completedTurns = 0
      child.onMessage((message) => {
        const parsed = readOnlyRunMessageSchema.safeParse(message)
        if (parsed.data?.method === 'turn/completed') completedTurns += 1
      })
      const estimate = runDifficultyEstimate(
        child,
        { ...input, cwd: repository, workItemName },
        new AbortController().signal
      )
      if (expectedError) await assert.rejects(estimate, expectedError)
      else assert.equal((await estimate).difficulty, 'medium')
      assert.equal(completedTurns, expectedTurns)
    } finally {
      await child.stop()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('accepts repository evidence from completed commands after read-only approval', () =>
  checkEstimate('Change the proposal generator', 2))

test('accepts native Codex listing and reading without relying on commandActions', () =>
  checkEstimate('Native evidence', 2))

test('combines a normalized Codex listing with a native read', () =>
  checkEstimate('Native evidence Normalized listing', 2))

test('combines a native Codex listing with a normalized read', () =>
  checkEstimate('Native evidence Normalized read', 2))

test('accepts a native read with an absolute file path inside the repository', () =>
  checkEstimate('Native evidence Absolute read', 2))

test('proceeds with estimation after a single inspection retry supplies evidence', () =>
  checkEstimate('Native evidence Retry succeeds', 3))

test('fails after two inspection Turns that merely describe repository inspection', () =>
  checkEstimate('Skip repository tools', 2, /did not list repository files/))

test('checks the retry for a complete set of evidence from that Turn', () =>
  checkEstimate('Native evidence Split evidence', 2, /did not list repository files/))

test('estimates after only listing files when the repository has no tracked files', () =>
  checkEstimate('Empty repository', 2))

test('declines POSIX reads outside the repository', () =>
  checkEstimate('Escape repository', 1, /did not complete/))

test('declines PowerShell provider reads outside the repository', () =>
  checkEstimate('Read environment', 1, /did not complete/))

test('rejects native listing commands run outside the repository', () =>
  checkEstimate('Native evidence Outside listing', 2, /did not list repository files/))

test('rejects normalized Codex listings run outside the repository', () =>
  checkEstimate(
    'Native evidence Normalized listing Outside listing',
    2,
    /did not list repository files/
  ))

test('rejects normalized Codex reads with a nonzero exit code', () =>
  checkEstimate(
    'Native evidence Normalized read Nonzero read',
    2,
    /did not inspect relevant repository files/
  ))

for (const scenario of [
  'Failed read',
  'Nonzero read',
  'Missing exit code',
  'Incomplete read',
  'Unrecognized read',
  'Compound read',
  'Missing file',
  'Outside read',
  'Linked read'
])
  test(`rejects invalid native read evidence (${scenario})`, () =>
    checkEstimate(`Native evidence ${scenario}`, 2, /did not inspect relevant repository files/))
