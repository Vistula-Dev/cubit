import assert from 'node:assert/strict'
import { mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { CheckoutGuard, type CheckoutUser } from '../../../src/main/conversations/CheckoutGuard.ts'
import { SendRefusedError } from '../../../src/main/conversations/SendRefusedError.ts'
import type { SendRefusal } from '../../../src/shared/conversations.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'

interface FakeUser extends CheckoutUser {
  endTurn: () => void
}

/** A Conversation whose Turn runs until `endTurn`. */
function user(title: string): FakeUser {
  let endTurn = (): void => {}
  const finished = new Promise<void>((resolve) => (endTurn = resolve))
  return { id: title, title, whenFinished: () => finished, endTurn }
}

const recorded = async (): Promise<void> => {}
const started = async (): Promise<string> => 'started'

function refusedWith(refusal: SendRefusal): (error: unknown) => boolean {
  return (error) => {
    assert.ok(error instanceof SendRefusedError)
    assert.deepEqual(error.refusal, refusal)
    return true
  }
}

const busy = (title: string): SendRefusal => ({
  kind: 'checkoutBusy',
  conversation: { id: title, title }
})

test('one Conversation at a time may write in a checkout, whatever path leads to it', async (t) => {
  const { cwd } = await temporaryRepository(t)
  const guard = new CheckoutGuard(recorded)
  const first = user('Startup research')
  const second = user('Second')
  await mkdir(join(cwd, 'nested'))
  const link = join(cwd, 'link')
  await symlink(cwd, link, 'junction')

  await guard.use(cwd, first, 'write', started)
  for (const path of [cwd, join(cwd, 'nested'), link])
    await assert.rejects(
      guard.use(path, second, 'write', async () => assert.fail('The Turn must not start.')),
      refusedWith(busy('Startup research'))
    )
  assert.equal(await guard.use(cwd, second, 'read', started), 'started')

  first.endTurn()
  assert.equal(await guard.use(cwd, second, 'write', started), 'started')
})

test('Turns in separate worktrees write at the same time', async (t) => {
  const repository = await temporaryRepository(t)
  await repository.commit('first')
  const other = join(repository.cwd, 'worktree')
  await repository.git('worktree', 'add', other, '-b', 'other')
  const guard = new CheckoutGuard(recorded)

  await guard.use(repository.cwd, user('First'), 'write', started)
  assert.equal(await guard.use(other, user('Second'), 'write', started), 'started')
})

test('a checkout that another Conversation reads can be written but not switched', async (t) => {
  const { cwd } = await temporaryRepository(t)
  const guard = new CheckoutGuard(recorded)
  const reader = user('Reader')
  const writer = user('Writer')

  await guard.use(cwd, reader, 'read', started)
  await guard.use(cwd, writer, 'write', async (checkout) => {
    assert.throws(() => checkout.assertCanSwitch(), refusedWith(busy('Reader')))
    reader.endTurn()
    await new Promise(setImmediate)
    checkout.assertCanSwitch()
  })
})

test('a Turn that ended keeps the next one waiting until its changes are recorded', async (t) => {
  const { cwd } = await temporaryRepository(t)
  let finishRecording = (): void => {}
  const recording = new Promise<void>((resolve) => (finishRecording = resolve))
  const guard = new CheckoutGuard(() => recording)
  const first = user('First')
  await guard.use(cwd, first, 'write', started)
  first.endTurn()
  await new Promise(setImmediate)

  const events: string[] = []
  const next = guard.use(cwd, user('Second'), 'write', async () => events.push('started'))
  await new Promise((resolve) => setTimeout(resolve, 100))
  events.push('recorded')
  finishRecording()
  await next
  assert.deepEqual(events, ['recorded', 'started'])
})

test('a failed start frees the checkout, and a Conversation never blocks itself', async (t) => {
  const { cwd } = await temporaryRepository(t)
  const guard = new CheckoutGuard(recorded)
  // No Turn began, so there is none to wait for.
  const failed = { ...user('Failed'), whenFinished: async () => {} }
  await assert.rejects(
    guard.use(cwd, failed, 'write', async () => {
      throw new Error('No provider.')
    }),
    /No provider/
  )
  const next = user('Next')
  await guard.use(cwd, next, 'write', started)
  assert.equal(await guard.use(cwd, next, 'write', started), 'started')
  await assert.rejects(guard.use(cwd, failed, 'write', started), refusedWith(busy('Next')))
})

test('only one of several waiting Conversations writes next', async (t) => {
  const { cwd } = await temporaryRepository(t)
  let finishRecording = (): void => {}
  const recording = new Promise<void>((resolve) => (finishRecording = resolve))
  const guard = new CheckoutGuard(() => recording)
  const first = user('First')
  await guard.use(cwd, first, 'write', started)
  first.endTurn()
  await new Promise(setImmediate)

  const waiting = ['Second', 'Third'].map((title) => guard.use(cwd, user(title), 'write', started))
  await new Promise((resolve) => setTimeout(resolve, 100))
  finishRecording()
  const results = await Promise.allSettled(waiting)
  assert.deepEqual(results.map(({ status }) => status).sort(), ['fulfilled', 'rejected'])
})
