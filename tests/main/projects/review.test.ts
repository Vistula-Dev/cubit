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
  getReviewMessage,
  pullRequestChangeReasons,
  reviewChangeRequestReasons,
  reviewNeedsImplementationChanges
} from '../../../src/shared/workItems/review.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../src/shared/workItems/workItemTimeline.ts'
import type { CheckResult } from '../../../src/shared/workItems/checks.ts'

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

test('implementation handoff is offered only for unresolved actionable changes in the latest completed review', () => {
  const now = new Date().toISOString()
  const makeTurn = (
    assistantText: string,
    status: 'completed' | 'active' = 'completed'
  ): ConversationTurn =>
    conversationTurnSchema.parse({
      id: randomUUID(),
      messages: [],
      status,
      error: null,
      createdAt: now,
      updatedAt: now,
      prompt: 'Review',
      assistantText
    })
  const report =
    '## Compliance\n\nStandards were reviewed.\n\n## Fulfillment\n\nDue dates are implemented.\n\n## Must fix\n\n1. **Due-date highlighting becomes stale after midnight** (`src/App.tsx:23-29`)\n   - **Fix:** Refresh when the local calendar day changes.\n\nVerdict: fix 1 first.\n\nNot checked: Manual browser verification.'
  assert.equal(
    reviewNeedsImplementationChanges({ purpose: 'review', turns: [makeTurn(report)] }),
    true
  )
  for (const heading of [
    'Required changes',
    'Required implementation changes',
    'Required fixes',
    'Action items',
    'Actionable findings'
  ])
    assert.equal(
      reviewNeedsImplementationChanges({
        purpose: 'review',
        turns: [makeTurn(`## ${heading}\n\n- Correct the date boundary.`)]
      }),
      true
    )
  for (const text of [
    '## Must fix\n\nNone.',
    '## Required changes\n\n- No implementation changes are required.',
    '## Must fix\n',
    '## Compliance\n\nPass.\n\n## Fulfillment\n\nAll requirements pass.',
    '## Automated checks\n\nThe dependency installer failed.'
  ])
    assert.equal(
      reviewNeedsImplementationChanges({ purpose: 'review', turns: [makeTurn(text)] }),
      false
    )
  assert.equal(
    reviewNeedsImplementationChanges({
      purpose: 'review',
      turns: [makeTurn(`${report}\n\n<!-- cubit-review-changes: none -->`)]
    }),
    false
  )
  assert.equal(
    reviewNeedsImplementationChanges({
      purpose: 'review',
      turns: [makeTurn('<!-- cubit-review-changes: required -->\n\nNot checked: browser testing.')]
    }),
    true
  )
  const required = makeTurn('A correction is needed.\n\n<!-- cubit-review-changes: required -->')
  assert.equal(reviewNeedsImplementationChanges({ purpose: 'review', turns: [required] }), true)
  assert.equal(
    reviewNeedsImplementationChanges({ purpose: 'implementation', turns: [required] }),
    false
  )
  for (const turn of [
    makeTurn('All requirements pass.\n<!-- cubit-review-changes: none -->'),
    makeTurn('No status metadata'),
    makeTurn(required.assistantText, 'active')
  ])
    assert.equal(
      reviewNeedsImplementationChanges({ purpose: 'review', turns: [required, turn] }),
      false
    )
  assert.equal(getReviewMessage(required.assistantText), 'A correction is needed.')
  assert.equal(getReviewMessage('Done.\n<!-- Cubit-Review-Changes: None -->'), 'Done.')
})

test('reviewChangeRequestReasons combines findings, failed checks, and pull request conflicts', () => {
  const now = new Date().toISOString()
  const makeTurn = (assistantText: string): ConversationTurn =>
    conversationTurnSchema.parse({
      id: randomUUID(),
      messages: [],
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      prompt: 'Review',
      assistantText
    })
  const check = { id: randomUUID(), name: 'Tests', script: 'pnpm test' }
  const cleanReview = {
    purpose: 'review' as const,
    turns: [makeTurn('All clear.\n<!-- cubit-review-changes: none -->')]
  }
  const findingsReview = {
    purpose: 'review' as const,
    turns: [makeTurn('Fix timezone.\n<!-- cubit-review-changes: required -->')]
  }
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
  assert.deepEqual(reviewChangeRequestReasons(cleanReview, [], false), [])
  assert.deepEqual(reviewChangeRequestReasons(findingsReview, [], false), ['findings'])
  assert.deepEqual(reviewChangeRequestReasons(cleanReview, failedTimeline, false), ['failedChecks'])
  assert.deepEqual(reviewChangeRequestReasons(cleanReview, [], true), ['pullRequestConflict'])
  assert.deepEqual(reviewChangeRequestReasons(findingsReview, failedTimeline, true), [
    'findings',
    'failedChecks',
    'pullRequestConflict'
  ])
})

test('GitHub gives reasons for a change request only while the pull request is open', () => {
  const requirements = {
    status: 'available',
    required: [{ name: 'build', result: 'failed', url: null }],
    optional: [],
    approvals: { missing: 0, changesRequested: false },
    conflicts: true,
    checksUrl: null
  } as const
  const open = { state: 'open', mergeState: 'blocked' } as const
  assert.deepEqual(
    pullRequestChangeReasons(open, {
      ...requirements,
      required: [...requirements.required],
      optional: []
    }),
    ['pullRequestConflict', 'pullRequestCheck']
  )
  assert.deepEqual(pullRequestChangeReasons({ ...open, mergeState: 'dirty' }), [
    'pullRequestConflict'
  ])
  assert.deepEqual(pullRequestChangeReasons({ ...open, mergeState: 'behind' }), [
    'pullRequestBehind'
  ])
  assert.deepEqual(pullRequestChangeReasons({ state: 'merged', mergeState: 'dirty' }), [])
  assert.deepEqual(pullRequestChangeReasons(null), [])
})
