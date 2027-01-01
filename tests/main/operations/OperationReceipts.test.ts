import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  OperationReceipts,
  type OperationCheck,
  type OperationInput,
  type OperationResult
} from '../../../src/main/operations/OperationReceipts.ts'
import { answerOperations } from '../../../src/main/operations/registerOperations.ts'
import type { OperationReceipt } from '../../../src/shared/operationReceipt.ts'

const remote = { label: 'Backend task', url: 'https://app.clickup.com/t/1' }
const createTask: OperationInput = {
  kind: 'createTask',
  effect: 'create',
  projectId: randomUUID(),
  workItemId: randomUUID(),
  destination: 'Backend list'
}

async function temporaryDirectory(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-operations-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

/** A remote service whose answers the test decides. It counts what it was asked to write. */
class FakeOwner {
  sent = 0
  onCheck: () => Promise<OperationCheck> = async () => ({ outcome: 'notFound' })
  onRetry: () => Promise<OperationResult> = async () => ({ state: 'confirmed', remote })
  check = (): Promise<OperationCheck> => this.onCheck()
  retry = (): Promise<OperationResult> => {
    this.sent++
    return this.onRetry()
  }
}

/** A create that was sent and whose answer never arrived. */
async function lostCreate(
  directory: string,
  input = createTask
): Promise<{ receipts: OperationReceipts; owner: FakeOwner; id: string }> {
  const receipts = new OperationReceipts(directory)
  const owner = new FakeOwner()
  receipts.registerOwner(input.kind, owner)
  const { id } = await receipts.begin(input)
  await receipts.requested(id)
  await receipts.settle(id, { state: 'unknown', error: 'The connection was lost.' })
  return { receipts, owner, id }
}

const only = async (receipts: OperationReceipts): Promise<OperationReceipt> => {
  const list = await receipts.list()
  assert.equal(list.length, 1)
  return list[0]
}

test('a receipt is on disk before the request leaves', async (t) => {
  const directory = await temporaryDirectory(t)
  const receipts = new OperationReceipts(directory)
  const { id, state, requestedAt } = await receipts.begin(createTask)
  assert.deepEqual([state, requestedAt], ['saved', null])
  assert.equal((await only(new OperationReceipts(directory))).state, 'saved')
  assert.equal((await receipts.requested(id)).state, 'requested')
  const file = await readFile(join(directory, 'integrations', 'operations.json'), 'utf8')
  assert.equal(JSON.parse(file).receipts[0].state, 'requested')
})

test('a create with a lost answer is not sent again before a check found nothing', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t))
  assert.equal((await only(receipts)).state, 'unknown')
  await assert.rejects(receipts.retry(id), /Check/)
  await assert.rejects(receipts.requested(id), /Check/)
  assert.equal(owner.sent, 0)

  assert.equal((await receipts.check(id)).state, 'failed')
  const confirmed = await receipts.retry(id)
  assert.deepEqual(
    [confirmed.state, confirmed.remote, confirmed.error],
    ['confirmed', remote, null]
  )
  assert.equal(owner.sent, 1)
  await assert.rejects(receipts.retry(id), /already confirmed/)
})

test('a check that finds the object confirms it with its link and sends nothing', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t))
  owner.onCheck = async () => ({ outcome: 'found', remote })
  const receipt = await receipts.check(id)
  assert.deepEqual([receipt.state, receipt.remote], ['confirmed', remote])
  assert.ok(receipt.confirmedAt)
  assert.equal(owner.sent, 0)
})

test('an unreachable check leaves the outcome unknown and the retry refused', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t))
  for (const onCheck of [
    async (): Promise<OperationCheck> => ({ outcome: 'unavailable' }),
    async (): Promise<OperationCheck> => {
      throw new Error('fetch failed')
    }
  ]) {
    owner.onCheck = onCheck
    const receipt = await receipts.check(id)
    assert.equal(receipt.state, 'unknown')
    assert.match(receipt.error!, /could not be reached/)
  }
  await assert.rejects(receipts.retry(id), /Check/)
})

test('an edit is also sent again only after a check', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t), {
    ...createTask,
    kind: 'editTask',
    effect: 'edit'
  })
  await assert.rejects(receipts.retry(id), /Check/)
  await receipts.check(id)
  assert.equal((await receipts.retry(id)).state, 'confirmed')
  assert.equal(owner.sent, 1)
})

test('a retry that throws has an unknown outcome', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t))
  await receipts.check(id)
  owner.onRetry = async () => {
    throw new Error('socket hang up')
  }
  assert.equal((await receipts.retry(id)).state, 'unknown')
})

test('two windows that retry together send one request', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t))
  await receipts.check(id)
  const results = await Promise.allSettled([receipts.retry(id), receipts.retry(id)])
  assert.deepEqual(results.map(({ status }) => status).sort(), ['fulfilled', 'rejected'])
  assert.equal(owner.sent, 1)
})

test('a slow check does not overrule an answer that arrived meanwhile', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t))
  const answer = Promise.withResolvers<OperationCheck>()
  const started = Promise.withResolvers<void>()
  owner.onCheck = () => {
    started.resolve()
    return answer.promise
  }
  const check = receipts.check(id)
  await started.promise
  await receipts.settle(id, { state: 'confirmed', remote })
  answer.resolve({ outcome: 'notFound' })
  assert.equal((await check).state, 'confirmed')
})

test('a slow check does not judge a newer request', async (t) => {
  const { receipts, owner, id } = await lostCreate(await temporaryDirectory(t))
  const answer = Promise.withResolvers<OperationCheck>()
  const started = Promise.withResolvers<void>()
  owner.onCheck = () => {
    started.resolve()
    return answer.promise
  }
  const check = receipts.check(id)
  await started.promise
  await receipts.settle(id, { state: 'failed', error: 'Refused.' })
  owner.onRetry = async () => ({ state: 'unknown', error: 'The connection was lost.' })
  await receipts.retry(id)
  answer.resolve({ outcome: 'notFound' })
  assert.equal((await check).state, 'unknown')
})

test('a request that Cubit closed during is unknown after the restart', async (t) => {
  const directory = await temporaryDirectory(t)
  const before = new OperationReceipts(directory)
  const { id } = await before.begin(createTask)
  await before.requested(id)

  const after = new OperationReceipts(directory)
  assert.equal((await only(after)).state, 'unknown')
  await assert.rejects(after.requested(id), /Check/)
})

test('a receipt saved but never sent can be sent after the restart, once', async (t) => {
  const directory = await temporaryDirectory(t)
  const { id } = await new OperationReceipts(directory).begin(createTask)

  const after = new OperationReceipts(directory)
  const owner = new FakeOwner()
  after.registerOwner(createTask.kind, owner)
  const retry = after.retry(id)
  await assert.rejects(after.retry(id), /still being sent|already confirmed/)
  assert.equal((await retry).state, 'confirmed')
  assert.equal(owner.sent, 1)
})

test('every change is announced with the state that list returns', async (t) => {
  const receipts = new OperationReceipts(await temporaryDirectory(t))
  const states: string[] = []
  receipts.subscribe((list) => states.push(list[0]?.state ?? 'none'))
  const { id } = await receipts.begin(createTask)
  await receipts.requested(id)
  await assert.rejects(receipts.dismiss(id), /still being sent/)
  await receipts.settle(id, { state: 'failed', error: 'Refused.' })
  await receipts.dismiss(id)
  assert.deepEqual(states, ['saved', 'requested', 'failed', 'none'])
  assert.deepEqual(await receipts.list(), [])
})

test('confirmed receipts leave after thirty days, unknown ones stay', async (t) => {
  const directory = await temporaryDirectory(t)
  const receipts = new OperationReceipts(directory)
  const [old, recent, unknown] = await Promise.all([
    receipts.begin(createTask),
    receipts.begin(createTask),
    receipts.begin(createTask)
  ])
  await receipts.settle(old.id, { state: 'confirmed', remote })
  await receipts.settle(recent.id, { state: 'confirmed', remote })
  await receipts.settle(unknown.id, { state: 'unknown', error: 'Lost.' })

  const path = join(directory, 'integrations', 'operations.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString()
  for (const receipt of document.receipts) {
    if (receipt.id === old.id) receipt.confirmedAt = daysAgo(31)
    if (receipt.id === recent.id) receipt.confirmedAt = daysAgo(29)
    if (receipt.id === unknown.id) receipt.savedAt = receipt.requestedAt = daysAgo(90)
  }
  await writeFile(path, JSON.stringify(document))
  const kept = (await new OperationReceipts(directory).list()).map(({ id }) => id)
  assert.deepEqual(kept.sort(), [recent.id, unknown.id].sort())
})

test('credentials never reach the file', async (t) => {
  const directory = await temporaryDirectory(t)
  const receipts = new OperationReceipts(directory)
  const { id } = await receipts.begin({
    ...createTask,
    destination: 'https://user:hunter2@github.com/a/b'
  })
  await receipts.settle(id, {
    state: 'failed',
    error: 'Could not push to https://user:hunter2@github.com/a/b.git'
  })
  assert.doesNotMatch((await only(receipts)).error!, /hunter2/)
  await receipts.settle(id, {
    state: 'confirmed',
    remote: { label: 'Branch', url: 'https://user:hunter2@github.com/a/b' }
  })
  const receipt = await only(receipts)
  assert.deepEqual([receipt.state, receipt.remote], ['confirmed', null])
  const file = await readFile(join(directory, 'integrations', 'operations.json'), 'utf8')
  assert.doesNotMatch(file, /hunter2/)
})

test('a long remote label is shortened and keeps its link', async (t) => {
  const receipts = new OperationReceipts(await temporaryDirectory(t))
  const { id } = await receipts.begin(createTask)
  const { remote: saved } = await receipts.settle(id, {
    state: 'confirmed',
    remote: { ...remote, label: 'a'.repeat(2000) }
  })
  assert.deepEqual(saved, { ...remote, label: 'a'.repeat(500) })
})

test('a result that cannot be saved still ends the request', async (t) => {
  const directory = await temporaryDirectory(t)
  const receipts = new OperationReceipts(directory)
  const { id } = await receipts.begin(createTask)
  await receipts.requested(id)
  await writeFile(join(directory, 'integrations', 'operations.json'), '{ damaged')
  await assert.rejects(receipts.settle(id, { state: 'unknown', error: 'Lost.' }))
  assert.equal((await only(receipts)).state, 'unknown')
})

test('a saved push with a property that Cubit does not know stays readable', async (t) => {
  const directory = await temporaryDirectory(t)
  const push = {
    repositoryId: 5,
    branch: 'cubit/feature',
    commit: 'a'.repeat(40),
    commits: null,
    skipReview: false
  }
  await new OperationReceipts(directory).begin({ ...createTask, kind: 'push', push })
  const path = join(directory, 'integrations', 'operations.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  document.receipts[0].push.removedProperty = true
  await writeFile(path, JSON.stringify(document))
  assert.deepEqual((await only(new OperationReceipts(directory))).push, push)
})

test('a damaged file blocks new operations and is not overwritten', async (t) => {
  const directory = await temporaryDirectory(t)
  const path = join(directory, 'integrations', 'operations.json')
  await mkdir(join(directory, 'integrations'))
  await writeFile(path, '{ damaged')
  await assert.rejects(new OperationReceipts(directory).begin(createTask))
  assert.equal(await readFile(path, 'utf8'), '{ damaged')
})

test('requests from the interface get filtered receipts or a reason', async (t) => {
  const { receipts, id } = await lostCreate(await temporaryDirectory(t))
  const list = await answerOperations(receipts, {
    action: 'list',
    workItemId: createTask.workItemId
  })
  assert.ok(list.ok && 'receipts' in list)
  assert.deepEqual(
    list.receipts.map((receipt) => receipt.id),
    [id]
  )
  assert.deepEqual(await answerOperations(receipts, { action: 'list', projectId: randomUUID() }), {
    ok: true,
    receipts: []
  })
  const refused = await answerOperations(receipts, { action: 'retry', id })
  assert.ok(!refused.ok)
  assert.match(refused.error, /Check/)
  assert.equal((await answerOperations(receipts, { action: 'settle', id })).ok, false)
})
