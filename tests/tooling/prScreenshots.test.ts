import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { publishScreenshots } from '../../scripts/pr-screenshots.ts'

test('publishScreenshots keeps earlier images, pins links, and leaves the checkout alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-pr-screenshots-test-'))
  const remote = join(root, 'remote.git')
  const checkout = join(root, 'checkout')
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: checkout, encoding: 'utf8', stdio: 'pipe' }).trim()
  try {
    execFileSync('git', ['init', '--bare', remote], { stdio: 'pipe' })
    execFileSync('git', ['init', '-b', 'feat/panel', checkout], { stdio: 'pipe' })
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.com')
    git('remote', 'add', 'origin', 'https://github.com/example/app.git')
    // Git sends the GitHub address to the local repository instead.
    git('config', `url.${remote}.insteadOf`, 'https://github.com/example/app.git')
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    await writeFile(join(checkout, 'panel-open.png'), image)
    await writeFile(join(checkout, 'after.gif'), 'gif')
    await writeFile(join(checkout, 'staged.txt'), 'staged')
    git('add', 'staged.txt')
    const status = git('status', '--porcelain')

    const markdown = publishScreenshots(checkout, ['panel-open.png'])
    const first = git('ls-remote', 'origin', 'refs/heads/pr-screenshots').split('\t')[0]
    assert.equal(
      markdown,
      `![panel open](https://github.com/example/app/blob/${first}/feat/panel/panel-open.png?raw=true)`
    )
    assert.deepEqual(
      execFileSync('git', ['cat-file', 'blob', `${first}:feat/panel/panel-open.png`], {
        cwd: remote
      }),
      image
    )

    publishScreenshots(checkout, ['after.gif'])
    git('fetch', 'origin', 'refs/heads/pr-screenshots')
    assert.equal(
      git('ls-tree', '-r', '--name-only', 'FETCH_HEAD'),
      'feat/panel/after.gif\nfeat/panel/panel-open.png'
    )
    assert.equal(git('rev-parse', 'FETCH_HEAD^'), first)
    assert.equal(git('status', '--porcelain'), status)

    assert.throws(() => publishScreenshots(checkout, ['staged.txt']), /Not an image/)
    assert.throws(() => publishScreenshots(checkout, ['a/x.png', 'b/x.png']), /same file name/)
  } finally {
    await rm(root, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 })
  }
})
