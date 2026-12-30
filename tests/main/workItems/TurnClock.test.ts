import { previousTurnWork } from '../../../src/shared/turnTiming.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { TurnClock } from '../../../src/main/workItems/TurnClock.ts'

test('only the last answer resumes work, and another Turn starts at zero', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  const clock = new TurnClock()
  t.mock.timers.tick(5000)
  clock.setPending(1)
  clock.setPending(2)
  t.mock.timers.tick(7200000)
  clock.setPending(1)
  t.mock.timers.tick(1000)
  assert.equal(clock.elapsed(), 5000)
  assert.equal(clock.snapshot.runningSince, null)
  clock.setPending(0)
  t.mock.timers.tick(2000)
  assert.equal(clock.elapsed(), 7000)
  clock.stop()
  const followUp = new TurnClock()
  const turns = [{ timing: clock.snapshot }, { timing: followUp.snapshot }]
  assert.equal(followUp.elapsed(), 0)
  t.mock.timers.tick(3000)
  assert.equal(previousTurnWork(turns) + followUp.elapsed(), 10000)
})
