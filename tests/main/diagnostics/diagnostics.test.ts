import assert from 'node:assert/strict'
import test from 'node:test'
import { redactDiagnostic } from '../../../src/main/diagnostics/redact.ts'
import { collectEvidence } from '../../../src/main/diagnostics/collectEvidence.ts'
import { diagnosticRequestSchema } from '../../../src/shared/diagnostics.ts'
import type { PersistedAppState } from '../../../src/main/persistence/schemas.ts'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('redacts nested credentials, diffs, user paths and emails without changing source', () => {
  const source = {
    access_token: 'secret-one',
    nested: [
      {
        password: 'secret-two',
        text: '+API_KEY="secret-three"\nAuthorization: Bearer secret-four\n--password secret-five'
      }
    ],
    command: 'C:\\Users\\Alice\\repo /home/bob/repo /Users/Carol/work user@example.com',
    diff: '+const apiKey = "secret-six";\n+token=secret-seven',
    url: 'https://alice:secret-eight@example.com/path',
    key: '-----BEGIN PRIVATE KEY-----\nsecret-nine\n-----END PRIVATE KEY-----',
    env: { OTHER_VALUE: 'secret-ten' },
    safe: 'Keep useful evidence'
  }
  const text = JSON.stringify(redactDiagnostic(source))
  for (const secret of [
    'secret-one',
    'secret-two',
    'secret-three',
    'secret-four',
    'secret-five',
    'secret-six',
    'secret-seven',
    'secret-eight',
    'secret-nine',
    'secret-ten',
    'Alice',
    'bob',
    'Carol',
    'user@example.com'
  ])
    assert.ok(!text.includes(secret), secret)
  assert.ok(text.includes('Keep useful evidence'))
  assert.equal(source.access_token, 'secret-one')
})

test('bounds diagnostic content with visible truncation markers', () => {
  const text = JSON.stringify(redactDiagnostic({ huge: 'a'.repeat(3_000_000) }))
  assert.ok(text.length < 2_100_000)
  assert.match(text, /truncated/i)
})

test('redacts escaped and multiline credential values and paths embedded in code', () => {
  const input = {
    awsSecretAccessKey: 'structured-cloud-secret',
    diff: '+const password = "escaped\\"credential-tail";\n+const apiKey = `multiline\ncredential-body`;\nAWS_SECRET_ACCESS_KEY=cloud-secret\nAuthorization: Token custom-header-secret',
    path: String.raw`source: "C:\\Users\\Alice\\repository"`
  }
  const text = JSON.stringify(redactDiagnostic(input))
  for (const secret of [
    'structured-cloud-secret',
    'credential-tail',
    'credential-body',
    'cloud-secret',
    'custom-header-secret',
    'Alice'
  ])
    assert.ok(!text.includes(secret), secret)
})

test('redacts serialized JSON credentials and complete usernames containing spaces', () => {
  const text = JSON.stringify(
    redactDiagnostic({
      output: String.raw`tool output: {\"password\":\"sensitive-pass\",\"apiKey\":\"sensitive-key\"}`,
      path: String.raw`C:\\Users\\Alice Smith\\project`,
      mac: '/Users/Carol Jones/project'
    })
  )
  for (const secret of ['sensitive-pass', 'sensitive-key', 'Alice', 'Smith', 'Carol', 'Jones'])
    assert.ok(!text.includes(secret), secret)
})

test('strict diagnostic requests reject unknown fields, invalid IDs and oversized errors', () => {
  assert.equal(
    diagnosticRequestSchema.safeParse({ action: 'delete', id: '../state' }).success,
    false
  )
  assert.equal(diagnosticRequestSchema.safeParse({ action: 'state', extra: true }).success, false)
  assert.equal(
    diagnosticRequestSchema.safeParse({ action: 'error', message: 'x'.repeat(20_001) }).success,
    false
  )
})

test('collects only requested Work Items and preserves evidence without a workspace', async () => {
  const item = {
    id: 'item',
    projectId: 'project',
    name: 'bug',
    workspace: null,
    implementationRuns: [{ status: 'active' }],
    reviewRuns: [],
    timeline: [{ description: 'review evidence' }]
  }
  const state = {
    projects: [],
    ideas: [],
    workItems: [item, { ...item, id: 'unrelated', name: 'unrelated-secret' }],
    conversations: [
      { id: 'linked', workItemId: 'item' },
      { id: 'other', workItemId: 'unrelated' }
    ]
  } as unknown as PersistedAppState
  const result = await collectEvidence(state, ['item'], async () => {
    throw new Error('missing')
  })
  const text = JSON.stringify(result)
  assert.ok(text.includes('review evidence'))
  assert.ok(text.includes('linked'))
  assert.ok(!text.includes('unrelated-secret'))
  assert.match(text, /in.progress/)
  assert.match(text, /unavailable/)
})

test('captures committed, staged, unstaged and untracked Git changes from a dedicated workspace', async () => {
  const path = await mkdtemp(join(tmpdir(), 'cubit-diagnostic-git-'))
  const git = (args: string[]): string =>
    execFileSync('git', args, { cwd: path, encoding: 'utf8', windowsHide: true })
  try {
    git(['init'])
    git(['config', 'user.name', 'Test'])
    git(['config', 'user.email', 'test@example.com'])
    await writeFile(join(path, 'tracked.txt'), 'base\n')
    git(['add', '.'])
    git(['commit', '-m', 'base'])
    const base = git(['rev-parse', 'HEAD']).trim()
    await writeFile(join(path, 'tracked.txt'), 'committed evidence\n')
    git(['add', '.'])
    git(['commit', '-m', 'change'])
    await writeFile(join(path, 'staged.txt'), 'staged evidence\n')
    git(['add', '.'])
    await writeFile(join(path, 'tracked.txt'), 'unstaged evidence\n')
    await writeFile(join(path, 'untracked.txt'), 'untracked evidence\n')
    const state = {
      projects: [],
      ideas: [],
      conversations: [],
      workItems: [
        {
          id: 'item',
          projectId: 'project',
          workspace: { baseCommit: base },
          implementationRuns: [],
          reviewRuns: []
        }
      ]
    } as unknown as PersistedAppState
    const text = JSON.stringify(await collectEvidence(state, ['item'], async () => path))
    for (const evidence of [
      'committed evidence',
      'staged evidence',
      'unstaged evidence',
      'untracked evidence'
    ])
      assert.ok(text.includes(evidence), evidence)
  } finally {
    await rm(path, { recursive: true, force: true })
  }
})
