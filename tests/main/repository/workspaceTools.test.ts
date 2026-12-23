import { UserFacingError } from '../../../src/main/UserFacingError.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, basename, resolve } from 'node:path'
import test from 'node:test'
import { WorkspaceToolsService } from '../../../src/main/repository/WorkspaceToolsService.ts'

test('workspace tools browse files, reject escaping paths, and read live Git scopes', async () => {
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
    const baseCommit = git('rev-parse', 'HEAD')
    const service = new WorkspaceToolsService(async () => ({ path: root, baseCommit }))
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
    await writeFile(join(root, 'example.txt'), 'after\n')
    const unstaged = await service.request({ ...context, action: 'diff', scope: 'unstaged' })
    assert.ok(unstaged.ok && unstaged.text.includes('+after'))
    git('add', 'example.txt')
    const staged = await service.request({ ...context, action: 'diff', scope: 'staged' })
    assert.ok(staged.ok && staged.text.includes('+after'))
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'change')
    const branch = await service.request({ ...context, action: 'diff', scope: 'branch' })
    assert.ok(branch.ok && branch.text.includes('+after'))
    const withoutBase = new WorkspaceToolsService(async () => ({ path: root }))
    assert.equal(
      (await withoutBase.request({ ...context, action: 'diff', scope: 'branch' })).ok,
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
