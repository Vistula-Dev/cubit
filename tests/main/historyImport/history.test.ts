import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git } from '../../../src/main/repository/git.ts'
import { HistoryImportService } from '../../../src/main/historyImport/HistoryImportService.ts'

test('groups recent provider sessions by main checkout without modifying history', async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'history-')))
  t.after(() => rm(home, { force: true, recursive: true }))
  const repo = join(home, 'repo'),
    other = join(home, 'other'),
    linked = join(home, 'linked'),
    sub = join(repo, 'sub')
  for (const path of [repo, other]) await git(home, ['init', path])
  await mkdir(sub)
  await git(repo, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-m',
    'initial'
  ])
  await git(repo, ['worktree', 'add', '--detach', linked])
  const claude = join(home, 'projects', 'example'),
    codex = join(home, 'sessions', '2026', '01', '02')
  for (const path of [claude, codex]) await mkdir(path, { recursive: true })
  const timestamp = new Date().toISOString(),
    old = new Date(Date.now() - 31 * 86400000).toISOString()
  const file = join(claude, 'one.jsonl')
  const content = '{}\n' + JSON.stringify({ sessionId: 'one', cwd: sub, timestamp })
  await writeFile(file, content)
  await writeFile(join(claude, 'bad.jsonl'), '{')
  await writeFile(
    join(claude, 'old.jsonl'),
    JSON.stringify({ sessionId: 'old', cwd: home, timestamp: old })
  )
  for (const [id, cwd] of [
    ['two', linked],
    ['three', other],
    ['own', repo],
    ['deleted', join(home, 'workspaces', 'deleted')],
    ['missing', join(home, 'gone')]
  ]) {
    await writeFile(
      join(codex, id + '.jsonl'),
      JSON.stringify({ type: 'session_meta', payload: { id, cwd, timestamp: old } }) +
        '\n' +
        JSON.stringify({ type: 'event_msg', timestamp })
    )
  }
  const result = await new HistoryImportService().scan(
    { claude: home, codex: home, workspace: join(home, 'workspaces'), excluded: new Set(['own']) },
    new AbortController().signal,
    () => {}
  )
  assert.equal(result.repositories.length, 2)
  assert.equal(result.repositories.find((r) => r.folder === repo)?.count, 2)
  assert.equal(result.repositories.find((r) => r.folder === other)?.count, 1)
  assert.equal(result.skipped, 1)
  assert.equal(result.invalid, 1)
  assert.equal(await readFile(file, 'utf8'), content)
})
