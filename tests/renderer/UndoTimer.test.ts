import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { UndoTimer } from '../../src/renderer/src/components/undo/UndoTimer.ts'

function startTimer(context: TestContext, seconds: number): { timer: UndoTimer; ended: number[] } {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const ended: number[] = []
  return { timer: new UndoTimer(seconds, () => ended.push(Date.now())), ended }
}

test('ends once after its seconds', (context) => {
  const { ended } = startTimer(context, 30)
  context.mock.timers.tick(29_999)
  assert.deepEqual(ended, [])
  context.mock.timers.tick(1)
  assert.deepEqual(ended, [30_000])
  context.mock.timers.tick(60_000)
  assert.equal(ended.length, 1)
})

test('a pause of a minute keeps the time that was left', (context) => {
  const { timer, ended } = startTimer(context, 10)
  context.mock.timers.tick(4_000)
  timer.pause('pointer')
  context.mock.timers.tick(60_000)
  assert.deepEqual(ended, [])
  timer.resume('pointer')
  context.mock.timers.tick(5_999)
  assert.deepEqual(ended, [])
  context.mock.timers.tick(1)
  assert.equal(ended.length, 1)
})

test('continues only when neither the pointer nor the focus holds it', (context) => {
  const { timer, ended } = startTimer(context, 10)
  context.mock.timers.tick(4_000)
  timer.pause('pointer')
  context.mock.timers.tick(1_000)
  timer.pause('focus')
  timer.resume('pointer')
  context.mock.timers.tick(60_000)
  assert.deepEqual(ended, [])
  timer.resume('focus')
  context.mock.timers.tick(5_999)
  assert.deepEqual(ended, [])
  context.mock.timers.tick(1)
  assert.equal(ended.length, 1)
})

test('resuming a running timer neither restarts nor doubles it', (context) => {
  const { timer, ended } = startTimer(context, 10)
  context.mock.timers.tick(4_000)
  timer.resume('focus')
  context.mock.timers.tick(6_000)
  assert.equal(ended.length, 1)
  context.mock.timers.tick(60_000)
  assert.equal(ended.length, 1)
})
