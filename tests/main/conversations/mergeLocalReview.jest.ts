import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { mergeLocalReview } from '../../../src/main/conversations/workflows/mergeLocalReview.ts'

const execute = promisify(execFile)

test('local review merges the recorded commit and protects the target checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-local-merge-'))
  const git = async (...args: string[]): Promise<string> =>
    (await execute('git', args, { cwd: directory, windowsHide: true })).stdout.trim()
  const commit = async (file: string, value: string): Promise<string> => {
    await writeFile(join(directory, file), value)
    await git('add', file)
    await git('commit', '-m', value)
    return git('rev-parse', 'HEAD')
  }
  try {
    await git('init', '-b', 'main')
    await git('config', 'user.name', 'Test')
    await git('config', 'user.email', 'test@example.com')
    await commit('shared.txt', 'base')
    await git('checkout', '-b', 'item')
    const accepted = await commit('shared.txt', 'item')
    await git('checkout', 'main')
    await commit('other.txt', 'target change')
    await writeFile(join(directory, 'dirty.txt'), 'uncommitted')
    await expect(mergeLocalReview(directory, 'main', accepted)).rejects.toThrow('uncommitted')
    await rm(join(directory, 'dirty.txt'))
    await expect(mergeLocalReview(directory, 'other', accepted)).rejects.toThrow('source branch')
    await git('remote', 'add', 'origin', 'https://github.com/owner/repo.git')
    await expect(mergeLocalReview(directory, 'main', accepted)).rejects.toThrow('GitHub remote')
    await git('remote', 'remove', 'origin')
    await mergeLocalReview(directory, 'main', accepted)
    await git('merge-base', '--is-ancestor', accepted, 'HEAD')
    expect(await git('show', 'HEAD:shared.txt')).toBe('item')
    await mergeLocalReview(directory, 'main', accepted)
    await git('checkout', '-b', 'conflict')
    const conflicting = await commit('shared.txt', 'conflicting')
    await git('checkout', 'main')
    await commit('shared.txt', 'target conflict')
    const before = await git('rev-parse', 'HEAD')
    await expect(mergeLocalReview(directory, 'main', conflicting)).rejects.toThrow(
      'cannot be merged cleanly'
    )
    expect(await git('rev-parse', 'HEAD')).toBe(before)
    expect(await git('status', '--porcelain')).toBe('')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
