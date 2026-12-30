import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GitHubWorkspace } from '../../../../src/main/integrations/github/GitHubWorkspace.ts'
import { gitCommands } from '../../../support/gitCommands.ts'
import { temporaryRepository } from '../../../support/temporaryRepository.ts'

test('the commits of a branch are read with the same number of Git commands for any history', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  const workspace = new GitHubWorkspace()
  await repository.write('old name.txt', 'one\ntwo\nthree\nfour\n')
  const base = await repository.commit('base')
  await repository.git('switch', '-c', 'side')
  await repository.write('side.txt', 'side\n')
  await repository.commit('Side work')
  await repository.git('switch', 'main')
  await repository.git('mv', 'old name.txt', 'new name.txt')
  await repository.write('binary.bin', Buffer.from([0, 1]))
  const renamed = await repository.commit('Rename: "quoted" \u2192 done')
  const few = await gitCommands(() => workspace.inspect(cwd, base))
  await repository.commit('Nothing changed')
  await repository.git('merge', '--no-ff', '-m', 'Merge side', 'side')

  const many = await gitCommands(async () => {
    const { commits, branch, clean } = await workspace.inspect(cwd, base)
    assert.deepEqual({ branch, clean }, { branch: 'main', clean: true })
    const side = [{ path: 'side.txt', added: 1, removed: 0 }]
    assert.deepEqual(Object.fromEntries(commits.map(({ title, files }) => [title, files])), {
      // A merge shows what it brought into the branch, and the merged commits are listed too.
      'Merge side': side,
      'Side work': side,
      'Nothing changed': [],
      'Rename: "quoted" \u2192 done': [
        { path: 'binary.bin', added: null, removed: null },
        { path: 'old name.txt \u2192 new name.txt', added: 0, removed: 0 }
      ]
    })
    assert.ok(commits.some(({ hash }) => hash === renamed))
  })
  assert.equal(many.length, few.length)
  assert.deepEqual((await workspace.inspect(cwd, 'HEAD')).commits, [])
})
