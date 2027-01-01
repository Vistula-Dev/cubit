import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { contextChipMaxBytes, type ContextChip } from '../../../../src/shared/contextChips'
import {
  githubReplySchema,
  type GitHubPullRequestProblem
} from '../../../../src/shared/integrations/github/contracts'
import { createGitHubService, createGitHubTestContext, type GitHubFixture } from './githubFixture'

const execute = promisify(execFile)
const { fixture, directory, options } = createGitHubTestContext()

const jobUrl = 'https://github.com/octocat/repo/actions/runs/1/job/7'
const failedCheck = { kind: 'check', name: 'build', url: jobUrl } as const
const logPath = '/repos/octocat/repo/actions/jobs/7/logs'

/** A line of a log as GitHub Actions writes it. */
function line(text: string): string {
  return `2027-01-01T00:39:12.2409275Z ${text}`
}

function checkRun(change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 7,
    name: 'build',
    conclusion: 'failure',
    details_url: jobUrl,
    html_url: jobUrl,
    app: { slug: 'github-actions' },
    output: { title: null, summary: null },
    ...change
  }
}

async function linked(...checkRuns: Record<string, unknown>[]): Promise<GitHubFixture> {
  const f = await fixture()
  f.setPr({ ...f.remotePr(), draft: false, mergeable_state: 'blocked' })
  await f.service.request({
    action: 'linkPullRequest',
    number: 42,
    projectId: f.projectId,
    workItemId: f.workItemId
  })
  const commit = `/repos/octocat/repo/commits/${f.head}`
  f.answers.set(`${commit}/check-runs`, { check_runs: checkRuns })
  f.answers.set(`${commit}/status`, { statuses: [] })
  return f
}

async function describe(
  f: GitHubFixture,
  problem: GitHubPullRequestProblem,
  service = f.service
): Promise<ContextChip> {
  const request = {
    action: 'describeProblem' as const,
    projectId: f.projectId,
    workItemId: f.workItemId,
    problem
  }
  const reply = githubReplySchema(request).parse(await service.request(request))
  if (!reply.ok) throw new Error(reply.error)
  return reply.context
}

test('a failed check is quoted with its name, link and the end of its failing step', async () => {
  const f = await linked(checkRun())
  f.answers.set(
    logPath,
    '\uFEFF' +
      [
        line('##[group]Run actions/checkout@v4'),
        line('Checked out'),
        line('##[group]Run pnpm test'),
        line('##[endgroup]'),
        line('\u001b[31mexpected "New text"\u001b[39m'),
        line('##[error]Process completed with exit code 1.'),
        line('##[group]Run actions/upload-artifact@v4'),
        line('Uploaded')
      ].join('\r\n')
  )

  expect(await describe(f, failedCheck)).toMatchObject({
    kind: 'quote',
    label: 'Failed check: build',
    source: { title: 'GitHub · #42 · build', url: jobUrl },
    parts: [
      {
        text: [
          '##[group]Run pnpm test',
          '##[endgroup]',
          'expected "New text"',
          '##[error]Process completed with exit code 1.'
        ].join('\n')
      }
    ]
  })
})

test('a step that fails after the failed one does not replace its output', async () => {
  const f = await linked(checkRun())
  f.answers.set('/repos/octocat/repo/actions/jobs/7', {
    steps: [
      { conclusion: 'success', completed_at: '2027-01-01T00:39:00Z' },
      { conclusion: 'failure', completed_at: '2027-01-01T00:39:12Z' },
      { conclusion: 'failure', completed_at: '2027-01-01T00:39:20Z' }
    ]
  })
  f.answers.set(
    logPath,
    [
      line('##[group]Run pnpm test'),
      line('##[error]Process completed with exit code 1.'),
      '2027-01-01T00:39:20.1Z ##[group]Run actions/upload-artifact@v4',
      '2027-01-01T00:39:20.2Z ##[error]No files were found'
    ].join('\n')
  )
  expect((await describe(f, failedCheck)).parts[0].text).toBe(
    '##[group]Run pnpm test\n##[error]Process completed with exit code 1.'
  )
})

test('a long log keeps its end within the limit of a chip', async () => {
  const f = await linked(checkRun())
  const lines = Array.from({ length: 5000 }, (_, index) => line(`żółw ${index}`))
  f.answers.set(logPath, [...lines, line('##[error]The last line')].join('\n'))

  const chip = await describe(f, failedCheck)
  const [{ text }] = chip.parts
  expect(Buffer.byteLength(text)).toBeLessThan(contextChipMaxBytes)
  expect(text.split('\n')[0]).toBe('[Earlier lines of the log were left out.]')
  expect(text.split('\n')[1]).toMatch(/^żółw \d+$/)
  expect(text.endsWith('żółw 4999\n##[error]The last line')).toBe(true)
})

test('secrets are removed before the log is shortened', async () => {
  const f = await linked(checkRun())
  const key = [
    '-----BEGIN PRIVATE KEY-----',
    ...Array.from({ length: 800 }, () => 'c2VjcmV0'.repeat(8)),
    '-----END PRIVATE KEY-----'
  ]
  f.answers.set(
    logPath,
    [...key, 'DEPLOY_TOKEN=hunter2', 'Authorization: Bearer abc.def', 'failed'].map(line).join('\n')
  )

  const [{ text }] = (await describe(f, failedCheck)).parts
  expect(text).not.toMatch(/c2VjcmV0|hunter2|abc\.def/)
  expect(text).toContain('[REDACTED PRIVATE KEY]')
  expect(text).toContain('failed')
})

test.each([
  ['gh: Not Found (HTTP 404)', { reason: 'missing', sent: 'refused' }, 'no longer has'],
  ['gh: Forbidden (HTTP 403)', { reason: 'denied', sent: 'refused' }, 'may not read'],
  ['offline', { reason: 'offline', sent: 'no' }, 'could not be reached']
] as const)('a log that cannot be read says why: %s', async (message, failure, reason) => {
  const f = await linked(checkRun())
  f.answers.set(logPath, new GitHubError(message, 'failed', { failure }))

  const chip = await describe(f, failedCheck)
  expect(chip).toMatchObject({ label: 'Failed check: build', source: { url: jobUrl } })
  expect(chip.parts[0].text).toContain('The log could not be read')
  expect(chip.parts[0].text).toContain(reason)
})

test('a check of another service is quoted with its summary, and no log is requested', async () => {
  const url = 'https://ci.example.com/7'
  const f = await linked(
    checkRun({
      details_url: url,
      app: { slug: 'example-ci' },
      output: { title: '2 tests failed', summary: 'password=hunter2 in date.test.ts' }
    })
  )
  const text = jest.spyOn(f.client, 'text')
  const chip = await describe(f, { kind: 'check', name: 'build', url })
  expect(chip.source.url).toBe(url)
  expect(chip.parts[0].text).toContain('2 tests failed')
  expect(chip.parts[0].text).toContain('date.test.ts')
  expect(chip.parts[0].text).not.toContain('hunter2')
  expect(text).not.toHaveBeenCalled()

  f.answers.set(`/repos/octocat/repo/commits/${f.head}/status`, {
    statuses: [
      { context: 'deploy', state: 'failure', description: 'Build crashed', target_url: null }
    ]
  })
  const status = await describe(f, { kind: 'check', name: 'deploy', url: null })
  expect(status.source.url).toBe('https://github.com/octocat/repo/pull/42')
  expect(status.parts[0].text).toContain('Build crashed')
})

test('checks with the same name are told apart by their link', async () => {
  const other = 'https://github.com/octocat/repo/actions/runs/2/job/8'
  const f = await linked(checkRun({ id: 8, details_url: other, html_url: other }), checkRun())
  f.answers.set(logPath, line('The right log'))
  expect((await describe(f, failedCheck)).parts[0].text).toBe('The right log')
})

test('a conflict names the target branch and the conflicting files, and changes nothing', async () => {
  const f = await linked()
  const bare = join(directory(), 'remote.git')
  await execute('git', ['clone', '--bare', join(directory(), 'repository'), bare])
  // Git passes the host and the command; the command runs on the bare repository instead.
  await f.git(f.cwd, 'config', 'core.sshCommand', `sh -c 'exec \${2%% *} "${bare}"' ssh`)
  await f.git(f.cwd, 'config', 'ssh.variant', 'simple')
  await f.git(f.cwd, 'push', bare, 'HEAD:refs/heads/cubit/feature')
  const other = join(directory(), 'other')
  await execute('git', ['clone', '-b', 'main', bare, other])
  await writeFile(join(other, 'example.txt'), 'changed on main')
  await writeFile(join(other, 'clean.txt'), 'no conflict')
  await f.git(other, 'add', '.')
  const author = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']
  await f.git(other, ...author, 'commit', '-m', 'Change main')
  await f.git(other, 'push', 'origin', 'main')
  const target = await f.git(other, 'rev-parse', 'HEAD')
  await writeFile(join(f.cwd, 'unsaved.txt'), 'still here')
  const state = async (): Promise<string[]> =>
    Promise.all([
      f.git(f.cwd, 'status', '--porcelain=v1', '--branch'),
      f.git(f.cwd, 'for-each-ref'),
      f.git(f.cwd, 'rev-parse', 'HEAD')
    ])
  const before = await state()

  const service = createGitHubService(f, options)
  const chip = await describe(f, { kind: 'conflict' }, service)
  expect(chip).toMatchObject({
    label: 'Merge conflicts with main',
    source: { title: 'GitHub · #42', url: 'https://github.com/octocat/repo/pull/42' }
  })
  expect(chip.parts[0].text).toBe(
    `Target branch: main (commit ${target})\nConflicting files:\n- example.txt`
  )
  expect(await state()).toEqual(before)
})

test('a conflict whose files cannot be found still names the target branch', async () => {
  const f = await linked()
  // The fixture's repository has no branch on GitHub yet.
  const chip = await describe(f, { kind: 'conflict' })
  expect(chip.parts[0].text).toContain('Target branch: main')
  expect(chip.parts[0].text).toContain('The conflicting files could not be found.')
})
