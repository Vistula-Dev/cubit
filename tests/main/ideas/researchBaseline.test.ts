import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { observeResearch } from '../../../src/main/ideas/researchBaseline.ts'
import {
  describeResearchBaseline,
  researchBaselineSchema
} from '../../../src/shared/ideas/researchBaseline.ts'
import { temporaryRepository, type TemporaryRepository } from '../../support/temporaryRepository.ts'

const projectId = randomUUID()

async function repositoryWithFiles(
  t: TestContext
): Promise<{ repository: TemporaryRepository; commit: string }> {
  const repository = await temporaryRepository(t)
  await repository.write('a.txt', 'a')
  await repository.write('b.txt', 'b')
  return { repository, commit: await repository.commit('first') }
}

test('names the branch, the commit and every uncommitted file', async (t) => {
  const { repository, commit } = await repositoryWithFiles(t)
  await repository.git('switch', '-c', 'dev')
  await repository.git('mv', 'a.txt', 'renamed.txt')
  await repository.write('new file.txt', 'new')
  const { baseline } = await observeResearch(projectId, repository.cwd)
  assert.deepEqual(baseline, {
    projectId,
    repositoryPath: repository.cwd,
    source: 'live',
    head: { kind: 'branch', name: 'dev', commit },
    uncommittedFiles: 2
  })
  assert.ok(researchBaselineSchema.safeParse(baseline).success)
  assert.equal(
    describeResearchBaseline(baseline),
    `dev · ${commit.slice(0, 7)} · 2 uncommitted files · live files`
  )
})

test('describes a detached checkout and a repository without commits', async (t) => {
  const { repository, commit } = await repositoryWithFiles(t)
  await repository.git('switch', '--detach')
  const detached = await observeResearch(projectId, repository.cwd)
  assert.deepEqual(detached.baseline.head, { kind: 'detached', commit })
  assert.equal(await detached.changed(), false)

  const empty = await temporaryRepository(t)
  await empty.write('draft.txt', 'draft')
  const unborn = await observeResearch(projectId, empty.cwd)
  assert.equal(
    describeResearchBaseline(unborn.baseline),
    'main · no commits yet · 1 uncommitted file · live files'
  )
  assert.equal(await unborn.changed(), false)
  await empty.commit('first')
  assert.equal(await unborn.changed(), true)
})

test('notices a commit and further edits of a file that was already changed', async (t) => {
  const { repository } = await repositoryWithFiles(t)
  await repository.write('a.txt', 'edited')
  const edited = await observeResearch(projectId, repository.cwd)
  assert.equal(await edited.changed(), false)
  await repository.write('a.txt', 'edited again')
  assert.equal(await edited.changed(), true)

  const committed = await observeResearch(projectId, repository.cwd)
  await repository.commit('second')
  assert.equal(await committed.changed(), true)
})

test('saves unknown when Git cannot tell', async (t) => {
  const outside = await mkdtemp(join(tmpdir(), 'cubit-no-repository-'))
  t.after(() => rm(outside, { recursive: true, force: true }))
  const { baseline, changed } = await observeResearch(projectId, outside)
  assert.deepEqual(baseline.head, { kind: 'unknown' })
  assert.equal(baseline.uncommittedFiles, null)
  assert.equal(await changed(), undefined)

  const { repository, commit } = await repositoryWithFiles(t)
  await repository.write('.git/index', 'broken')
  const broken = await observeResearch(projectId, repository.cwd)
  assert.deepEqual(broken.baseline.head, { kind: 'branch', name: 'main', commit })
  assert.equal(broken.baseline.uncommittedFiles, null)
})

test('leaves the index of the checkout untouched', async (t) => {
  const { repository } = await repositoryWithFiles(t)
  // Same content with a new time, which makes an ordinary status refresh the index.
  await repository.write('a.txt', 'a')
  const index = join(repository.cwd, '.git', 'index')
  const before = await readFile(index)
  const { baseline, changed } = await observeResearch(projectId, repository.cwd)
  assert.equal(baseline.uncommittedFiles, 0)
  await changed()
  assert.deepEqual(await readFile(index), before)
})
