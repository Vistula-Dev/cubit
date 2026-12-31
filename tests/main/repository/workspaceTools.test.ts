import { reportUnexpectedErrors, UserFacingError } from '../../../src/main/UserFacingError.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  mkdtemp,
  mkdir,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  utimes,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, basename, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { WorkspaceToolsService } from '../../../src/main/repository/WorkspaceToolsService.ts'
import type { DiffScope, WorkspaceToolReply } from '../../../src/shared/workspaceTools.ts'
import { gitCommands } from '../../support/gitCommands.ts'
import { temporaryRepository, type TemporaryRepository } from '../../support/temporaryRepository.ts'

test('workspace tools browse files, and reject escaping paths', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'cubit-tools-'))
  const root = join(temporary, 'repo')
  await mkdir(root)
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8' }).trim()
  const context = { projectId: randomUUID(), workItemId: null }
  try {
    git('init')
    await writeFile(join(root, 'example.txt'), 'before\n')
    git('add', '.')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base')
    const service = new WorkspaceToolsService(async () => ({ path: root }))
    await mkdir(join(root, 'folder'))
    await writeFile(join(root, 'binary.bin'), Buffer.from([0, 1, 2]))
    await writeFile(join(temporary, 'outside.txt'), 'private')
    await symlink(temporary, join(root, 'escape'), 'junction')
    const listing = await service.request({ ...context, action: 'files', path: '' })
    assert.ok(listing.ok)
    assert.ok(listing.files.some((file) => file.name === 'folder' && file.directory))
    assert.ok(!listing.files.some((file) => file.name === '.git' || file.name === 'escape'))
    assert.deepEqual(await service.request({ ...context, action: 'read', path: 'example.txt' }), {
      ok: true,
      text: 'before\n'
    })
    for (const path of ['../outside.txt', 'escape/outside.txt', '.git/config', 'binary.bin']) {
      assert.equal((await service.request({ ...context, action: 'read', path })).ok, false, path)
    }
    assert.equal(
      (await service.request({ ...context, action: 'files', path: temporary })).ok,
      false
    )
    assert.equal(
      (await service.request({ ...context, action: 'read', path: 'example.txt', unexpected: true }))
        .ok,
      false
    )
    const missing = new WorkspaceToolsService(async () => {
      throw new UserFacingError('Project was deleted.')
    })
    assert.deepEqual(await missing.request({ ...context, action: 'files', path: '' }), {
      ok: false,
      error: 'Project was deleted.'
    })
  } finally {
    // The junction must be removed before recursively removing its parent fixture.
    assert.equal(resolve(dirname(temporary)), resolve(tmpdir()))
    assert.ok(basename(temporary).startsWith('cubit-tools-'))
    await unlink(join(root, 'escape')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    await rm(temporary, { recursive: true, force: true })
  }
})

type ChangesReply = WorkspaceToolReply<'changes'>
type FileDiffReply = WorkspaceToolReply<'fileDiff'>

interface ChangesFixture extends TemporaryRepository {
  changes: (scope?: DiffScope, retry?: boolean) => Promise<ChangesReply>
  /** The kind, added and removed lines of each file, by its path. */
  summary: (scope?: DiffScope) => Promise<Record<string, unknown[]>>
  fileDiff: (path: string, scope?: DiffScope, previousPath?: string) => Promise<FileDiffReply>
  /** The text of a diff that is shown. */
  text: (path: string, scope?: DiffScope, previousPath?: string) => Promise<string>
}

async function changesFixture(t: TestContext, baseCommit?: string): Promise<ChangesFixture> {
  const repository = await temporaryRepository(t)
  const context = { projectId: randomUUID(), workItemId: null }
  const service = new WorkspaceToolsService(async () => ({ path: repository.cwd, baseCommit }))
  const fixture: ChangesFixture = {
    ...repository,
    changes: (scope = 'unstaged', retry = false) =>
      service.request({ ...context, action: 'changes', scope, retry }),
    summary: async (scope) => {
      const reply = await fixture.changes(scope)
      assert.ok(reply.ok, JSON.stringify(reply))
      return Object.fromEntries(
        reply.files.map(({ path, kind, added, removed }) => [path, [kind, added, removed]])
      )
    },
    fileDiff: (path, scope = 'unstaged', previousPath) =>
      service.request({
        ...context,
        action: 'fileDiff',
        scope,
        path,
        previousPath: previousPath ?? null
      }),
    text: async (path, scope, previousPath) => {
      const reply = await fixture.fileDiff(path, scope, previousPath)
      assert.ok(reply.ok && reply.content.shown, JSON.stringify(reply))
      return reply.content.text
    }
  }
  return fixture
}

test('changes list each file of a scope with its kind and lines', async (t) => {
  const repository = await changesFixture(t, 'base')
  await repository.write('edited.txt', 'one\ntwo\n')
  await repository.write('deleted.txt', 'gone\n')
  await repository.write('old name.txt', 'a\nb\nc\nd\ne\nf\n')
  await repository.write('binary.bin', Buffer.from([0, 1]))
  await repository.commit('base')
  await repository.git('branch', 'base')
  await repository.write('edited.txt', 'one\n2\nthree\n')
  await repository.write('binary.bin', Buffer.from([0, 2]))
  await unlink(join(repository.cwd, 'deleted.txt'))
  assert.deepEqual(await repository.summary(), {
    'binary.bin': ['modified', null, null],
    'deleted.txt': ['deleted', 0, 1],
    'edited.txt': ['modified', 2, 1]
  })
  assert.deepEqual(await repository.summary('staged'), {})

  await repository.git('mv', 'old name.txt', 'ne\u0142 name.txt')
  await repository.write('added [1].txt', 'new\n')
  await repository.git('add', '-A')
  const expected = {
    'added [1].txt': ['added', 1, 0],
    'binary.bin': ['modified', null, null],
    'deleted.txt': ['deleted', 0, 1],
    'edited.txt': ['modified', 2, 1],
    'ne\u0142 name.txt': ['renamed', 0, 0]
  }
  assert.deepEqual(await repository.summary(), {})
  assert.deepEqual(await repository.summary('staged'), expected)
  assert.match(await repository.text('added [1].txt', 'staged'), /^\+new$/m)
  assert.match(
    await repository.text('ne\u0142 name.txt', 'staged', 'old name.txt'),
    /^rename from old name\.txt$/m
  )
  await repository.commit('change')
  assert.deepEqual(await repository.summary('branch'), expected)
  assert.match(await repository.text('edited.txt', 'branch'), /^\+three$/m)
})

test('the branch scope needs a base commit', async (t) => {
  const repository = await changesFixture(t)
  await repository.commit('base')
  assert.equal((await repository.changes('branch')).ok, false)
  assert.equal((await repository.fileDiff('file.txt', 'branch')).ok, false)
})

test('IDs change only for the file whose content changes', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('a.txt', 'a\n')
  await repository.write('b.txt', 'b\n')
  await repository.commit('base')
  await repository.write('a.txt', 'x\n')
  await repository.write('b.txt', 'y\n')
  const first = await repository.changes()
  let repeated!: ChangesReply
  const commands = await gitCommands(async () => {
    repeated = await repository.changes()
  })
  // An unchanged list is not counted again.
  assert.equal(commands.length, 1)
  await repository.write('b.txt', 'z\n')
  const edited = await repository.changes()
  assert.ok(first.ok && repeated.ok && edited.ok)
  assert.equal(repeated.id, first.id)
  assert.deepEqual(repeated.files, first.files)
  assert.ok(repeated.readAt >= first.readAt)
  assert.notEqual(edited.id, first.id)
  assert.equal(edited.files[0].id, first.files[0].id)
  assert.notEqual(edited.files[1].id, first.files[1].id)
})

test('a diff above 10 MB leaves the other files readable', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('large.txt', 'base\n')
  await repository.write('one.txt', 'base\n')
  await repository.write('two.txt', 'base\n')
  await repository.commit('base')
  const large = 'content\n'.repeat(1_500_000)
  await repository.write('large.txt', large)
  await repository.write('one.txt', 'one\n')
  await repository.write('two.txt', 'two\n')
  assert.deepEqual(await repository.summary(), {
    'large.txt': ['modified', 1_500_000, 1],
    'one.txt': ['modified', 1, 1],
    'two.txt': ['modified', 1, 1]
  })
  assert.match(await repository.text('one.txt'), /^\+one$/m)
  assert.match(await repository.text('two.txt'), /^\+two$/m)
  const hidden = { ok: true, content: { shown: false, sizeBytes: large.length } }
  assert.deepEqual(await repository.fileDiff('large.txt'), hidden)
  await repository.git('add', '.')
  assert.deepEqual(await repository.fileDiff('large.txt', 'staged'), hidden)
  await repository.commit('large')
  // The larger version explains why the diff is not shown.
  await repository.write('large.txt', 'short\n')
  assert.deepEqual(await repository.fileDiff('large.txt'), hidden)
  await repository.git('rm', '-qf', 'large.txt')
  assert.deepEqual(await repository.fileDiff('large.txt', 'staged'), hidden)
})

test('personal Git settings do not change the list or a diff', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('a.txt', 'one\n\nthree\n')
  await repository.write('b.txt', 'b\n')
  await repository.commit('base')
  await repository.write('a.txt', 'one\n\n3\n')
  await repository.write('b.txt', 'c\n')
  const read = async (): Promise<unknown> => {
    const reply = await repository.changes()
    assert.ok(reply.ok)
    return [reply.id, reply.files, await repository.text('a.txt')]
  }
  const expected = await read()
  for (const [name, value] of [
    ['diff.noprefix', 'true'],
    ['color.ui', 'always'],
    ['color.diff', 'always'],
    ['diff.mnemonicPrefix', 'true'],
    ['diff.suppressBlankEmpty', 'true'],
    ['diff.renames', 'copies'],
    ['diff.orderFile', '.git/order'],
    ['diff.external', 'false']
  ])
    await repository.git('config', name, value)
  await writeFile(join(repository.cwd, '.git/order'), 'b.txt\n')
  assert.deepEqual(await read(), expected)
})

test('a merge conflict is listed as one file in either scope', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('both.txt', 'base\n')
  await repository.write('removed.txt', 'base\n')
  await repository.commit('base')
  await repository.git('switch', '-c', 'other')
  await repository.write('both.txt', 'theirs\n')
  await unlink(join(repository.cwd, 'removed.txt'))
  await repository.commit('theirs')
  await repository.git('switch', 'main')
  await repository.write('both.txt', 'ours\n')
  await repository.write('removed.txt', 'ours\n')
  await repository.commit('ours')
  await assert.rejects(repository.git('merge', 'other'))
  assert.deepEqual(await repository.summary(), {
    'both.txt': ['conflicted', 4, 0],
    'removed.txt': ['conflicted', 0, 0]
  })
  assert.deepEqual(Object.keys(await repository.summary('staged')), ['both.txt', 'removed.txt'])
  assert.match(await repository.text('both.txt'), /^\+theirs$/m)
  assert.equal(await repository.text('removed.txt'), '')
})

test('a deleted file that became a folder shows only its own diff', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('name', 'file\n')
  await repository.commit('base')
  await unlink(join(repository.cwd, 'name'))
  await mkdir(join(repository.cwd, 'name'))
  await repository.write('name/inside.txt', 'inside\n')
  await repository.git('add', '-A')
  const text = await repository.text('name', 'staged')
  assert.match(text, /^-file$/m)
  assert.doesNotMatch(text, /inside/)
})

test('a submodule is listed despite personal settings and its ID follows its commits', async (t) => {
  const library = await temporaryRepository(t)
  await library.commit('base')
  const repository = await changesFixture(t)
  await repository.git('-c', 'protocol.file.allow=always', 'submodule', 'add', library.cwd, 'sub')
  await repository.commit('add submodule')
  await repository.git('config', 'diff.ignoreSubmodules', 'all')
  const commitInside = async (): Promise<string> => {
    const author = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']
    await repository.git('-C', 'sub', ...author, 'commit', '--allow-empty', '-m', 'inside')
    const reply = await repository.changes()
    assert.ok(reply.ok)
    assert.deepEqual(
      reply.files.map(({ path }) => path),
      ['sub']
    )
    return reply.files[0].id
  }
  const first = await commitInside()
  assert.notEqual(await commitInside(), first)
  assert.match(await repository.text('sub'), /^\+Subproject commit/m)
})

test('checking never writes the index, also when only the time of a file changed', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('text.txt', 'text\n')
  await repository.write('binary.bin', Buffer.from([0, 1]))
  await repository.write('edited.txt', 'before\n')
  await repository.commit('base')
  await repository.write('edited.txt', 'after\n')
  const checked = await repository.changes()
  const later = new Date(Date.now() + 60_000)
  for (const file of ['text.txt', 'binary.bin'])
    await utimes(join(repository.cwd, file), later, later)
  const index = async (): Promise<number[]> => {
    const { ino, mtimeMs } = await stat(join(repository.cwd, '.git/index'))
    return [ino, mtimeMs]
  }
  const before = await index()
  const touched = await repository.changes()
  assert.ok(checked.ok && touched.ok)
  assert.equal(touched.id, checked.id)
  assert.deepEqual(await repository.summary(), { 'edited.txt': ['modified', 1, 1] })
  await repository.text('edited.txt')
  await repository.summary('staged')
  assert.deepEqual(await index(), before)
})

test('commits succeed while the changes are checked', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('file.txt', '0\n')
  await repository.commit('base')
  let committing = true
  const checks = Array.from({ length: 3 }, async () => {
    while (committing) assert.ok((await repository.changes()).ok)
  })
  try {
    for (let index = 1; index <= 10; index++) {
      await repository.write('file.txt', `${index}\n`)
      await repository.commit(`commit ${index}`)
    }
  } finally {
    committing = false
  }
  await Promise.all(checks)
})

test('a lasting failure is explained but reported once until a retry or a success', async (t) => {
  const repository = await changesFixture(t)
  await repository.write('file.txt', 'base\n')
  await repository.commit('base')
  const reports: unknown[] = []
  reportUnexpectedErrors((error) => reports.push(error))
  t.after(() => reportUnexpectedErrors((error) => console.error(error)))
  const index = join(repository.cwd, '.git/index')
  const breakGit = async (): Promise<void> => {
    await rename(index, `${index}.kept`)
    await writeFile(index, 'broken')
  }
  await breakGit()
  const failed = await repository.changes()
  assert.ok(!failed.ok)
  assert.match(failed.error, /index file smaller than expected/)
  assert.deepEqual(await repository.changes(), failed)
  assert.equal((await repository.changes('staged')).ok, false)
  assert.equal(reports.length, 1)
  assert.deepEqual(await repository.changes('unstaged', true), failed)
  assert.deepEqual(await repository.changes(), failed)
  assert.equal(reports.length, 2)

  await rename(`${index}.kept`, index)
  assert.ok((await repository.changes()).ok)
  assert.ok((await repository.changes('staged')).ok)
  await breakGit()
  assert.deepEqual(await repository.changes(), failed)
  assert.equal(reports.length, 3)
})
