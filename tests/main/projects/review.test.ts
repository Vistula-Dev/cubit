import { conversationTurnSchema, type ConversationTurn } from '../../../src/shared/conversations.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import {
  discoverProjectStandards,
  resolveStandardFile
} from '../../../src/main/projects/projectStandards.ts'
import {
  getReviewChecks,
  reviewChangeRequestReasons
} from '../../../src/shared/workItems/review.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../src/shared/workItems/workItemTimeline.ts'
import type { CheckResult } from '../../../src/shared/workItems/checks.ts'
import type { ReviewVerdictOutcome } from '../../../src/shared/workItems/reviewVerdict.ts'
import type { Run } from '../../../src/shared/workItems/runs.ts'

test('check projections preserve each batch and distinguish pending, running, successful and failed', () => {
  const checks = ['Pass', 'Timeout'].map((name) => ({ id: randomUUID(), name, script: 'test' }))
  const timeline = [
    createWorkItemTimelineEntry({ type: 'checks_started', description: 'Started', payload: checks })
  ]
  const append = (entry: WorkItemTimelineEntryInput): void => {
    timeline.push(createWorkItemTimelineEntry(entry))
  }
  assert.deepEqual(
    getReviewChecks(timeline).map(({ status }) => status),
    ['pending', 'pending']
  )
  append({ type: 'check_started', description: 'Running', payload: checks[0] })
  assert.deepEqual(
    getReviewChecks(timeline).map(({ status }) => status),
    ['running', 'pending']
  )
  const result: CheckResult = {
    checkId: checks[0].id,
    name: 'Pass',
    command: 'test',
    workingDirectory: 'repo',
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    exitCode: 0,
    stdout: 'evidence',
    stderr: '',
    outcome: 'pass'
  }
  append({ type: 'check_successful', description: 'Passed', payload: result })
  append({
    type: 'check_failed',
    description: 'Timeout',
    payload: {
      ...result,
      checkId: checks[1].id,
      outcome: 'timeout',
      exitCode: null,
      stderr: 'timeout'
    }
  })
  assert.deepEqual(
    getReviewChecks(timeline).map(({ status }) => status),
    ['successful', 'failed']
  )
  assert.equal(getReviewChecks(timeline)[0].result?.stdout, 'evidence')
  append({ type: 'checks_started', description: 'Rerun', payload: [checks[1]] })
  assert.deepEqual(
    getReviewChecks(timeline).map(({ status }) => status),
    ['pending']
  )
  assert.equal(getReviewChecks(timeline)[0].result, undefined)
})

test('standards discovery lists individual instruction files and rejects directories and escaping paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-standards-'))
  const repo = join(root, 'repo')
  try {
    await promisify(execFile)('git', ['init', repo])
    for (const directory of [
      'docs',
      '.github/instructions',
      '.cursor/rules',
      '.claude/rules',
      'src'
    ])
      await mkdir(join(repo, directory), { recursive: true })
    const expected = [
      'README.md',
      'CONTRIBUTING.md',
      'AGENTS.md',
      'CLAUDE.md',
      '.github/copilot-instructions.md',
      '.github/instructions/frontend.instructions.md',
      '.cursor/rules/style.mdc',
      '.claude/rules/testing.md',
      'docs/CODING_STANDARDS.md',
      'src/AGENTS.md'
    ]
    for (const path of [...expected, 'docs/unrelated.md', 'src/code.ts'])
      await writeFile(join(repo, path), 'instructions')
    await writeFile(join(root, 'outside.md'), 'outside')
    assert.deepEqual(await discoverProjectStandards(repo), expected.sort())
    assert.equal(await resolveStandardFile(repo, 'AGENTS.md'), join(repo, 'AGENTS.md'))
    await assert.rejects(resolveStandardFile(repo, 'docs'), /text files/)
    await assert.rejects(resolveStandardFile(repo, '../outside.md'), /inside the repository/)
    await assert.rejects(resolveStandardFile(repo, join(root, 'outside.md')), /repository-relative/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('reviewChangeRequestReasons combines findings, failed checks, and pull request conflicts', () => {
  const now = new Date().toISOString()
  const runId = randomUUID()
  const makeReview = (outcome: ReviewVerdictOutcome): { turns: ConversationTurn[] } => ({
    turns: [
      conversationTurnSchema.parse({
        id: randomUUID(),
        messages: [],
        status: 'completed',
        error: null,
        createdAt: now,
        updatedAt: now,
        prompt: 'Review',
        assistantText: '',
        runId,
        reviewVerdict: {
          outcome,
          recordedAt: now,
          commit: 'a'.repeat(40),
          tree: 'b'.repeat(40)
        }
      })
    ]
  })
  const workItem = (
    timeline: WorkItemTimelineEntry[] = []
  ): { reviewRuns: Run[]; timeline: WorkItemTimelineEntry[] } => ({
    reviewRuns: [{ id: runId } as Run],
    timeline
  })
  const check = { id: randomUUID(), name: 'Tests', script: 'pnpm test' }
  const cleanReview = makeReview('noChangesNeeded')
  const findingsReview = makeReview('changesNeeded')
  const failedTimeline = [
    createWorkItemTimelineEntry({
      type: 'checks_started',
      description: 'Running checks.',
      payload: [check]
    }),
    createWorkItemTimelineEntry({
      type: 'check_failed',
      description: 'Tests failed.',
      payload: {
        checkId: check.id,
        name: check.name,
        command: check.script,
        workingDirectory: '.',
        startedAt: now,
        finishedAt: now,
        stdout: '',
        stderr: 'boom',
        exitCode: 1,
        outcome: 'fail'
      }
    }),
    createWorkItemTimelineEntry({
      type: 'checks_complete',
      description: 'Checks complete.',
      payload: { successful: 0, failed: 1, cancelled: 0 }
    })
  ]
  assert.deepEqual(reviewChangeRequestReasons(cleanReview, workItem(), false), [])
  assert.deepEqual(reviewChangeRequestReasons(findingsReview, workItem(), false), ['findings'])
  assert.deepEqual(reviewChangeRequestReasons(cleanReview, workItem(failedTimeline), false), [
    'failedChecks'
  ])
  assert.deepEqual(reviewChangeRequestReasons(cleanReview, workItem(), true), [
    'pullRequestConflict'
  ])
  assert.deepEqual(reviewChangeRequestReasons(findingsReview, workItem(failedTimeline), true), [
    'findings',
    'failedChecks',
    'pullRequestConflict'
  ])
})
