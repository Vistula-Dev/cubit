import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkbenchCommands } from '../src/renderer/src/models/WorkbenchCommands.ts'

test('unavailable commands never execute and replacements use the latest state', () => {
  const commands = new WorkbenchCommands()
  let called = 0
  assert.equal(commands.execute('file.newProject'), false)
  const owner = Symbol()
  const dispose = commands.register(owner, [
    { id: 'file.newProject', enabled: false, run: () => called++ }
  ])
  assert.equal(commands.execute('file.newProject'), false)
  commands.register(owner, [{ id: 'file.newProject', run: () => (called += 2) }])
  dispose()
  assert.equal(commands.execute('file.newProject'), true)
  assert.equal(called, 2)
})

test('subscriptions publish stable snapshots and clean up commands', () => {
  const commands = new WorkbenchCommands()
  let changed = 0
  const unsubscribe = commands.subscribe(() => changed++)
  const initial = commands.getSnapshot()
  assert.equal(commands.getSnapshot(), initial)
  const dispose = commands.register(Symbol(), [{ id: 'go.search', run: () => {} }])
  assert.notEqual(commands.getSnapshot(), initial)
  assert.equal(changed, 1)
  dispose()
  assert.equal(commands.execute('go.search'), false)
  assert.equal(changed, 2)
  unsubscribe()
  commands.register(Symbol(), [])
  assert.equal(changed, 2)
})
