import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { enterBranch } from '../../../src/main/conversations/turnBranch.ts'
import type { SavedState } from '../../../src/main/persistence/SavedState.ts'
import { currentBranch, git } from '../../../src/main/repository/git.ts'
import { WorkspaceGitError } from '../../../src/main/repository/WorkspaceGitError.ts'

// Without a Work Item nothing is saved.
const store = {} as SavedState

test('a read-only Turn gets a temporary worktree and a refused switch is explained', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-turn-branch-'))
  const commit = async (content: string): Promise<void> => {
    await writeFile(join(cwd, 'file.txt'), content)
    await git(cwd, ['add', '.'])
    const author = ['-c', 'user.name=Cubit', '-c', 'user.email=cubit@example.invalid']
    await git(cwd, [...author, 'commit', '-m', content])
  }
  try {
    await git(cwd, ['init', '-b', 'main'])
    await commit('first')
    await git(cwd, ['switch', '-c', 'other'])
    await commit('second')
    await git(cwd, ['switch', 'main'])
    const request = { branch: 'other', cwd, confirmed: true, item: undefined }

    const temporary = await enterBranch(store, { ...request, readOnly: true })
    assert.equal(await readFile(join(temporary.cwd, 'file.txt'), 'utf8'), 'second')
    assert.equal(await currentBranch(cwd), 'main')
    await temporary.discard()
    await assert.rejects(readFile(join(temporary.cwd, 'file.txt')), { code: 'ENOENT' })

    await writeFile(join(cwd, 'file.txt'), 'uncommitted')
    await assert.rejects(enterBranch(store, { ...request, readOnly: false }), WorkspaceGitError)
    assert.equal(await currentBranch(cwd), 'main')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})
