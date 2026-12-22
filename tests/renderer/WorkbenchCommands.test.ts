import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkbenchCommands } from '../../src/renderer/src/components/workbench/WorkbenchCommands.ts'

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

test('command subscriptions publish stable presentation snapshots and clean up commands', () => {
  const commands = new WorkbenchCommands()
  let changed = 0
  const unsubscribe = commands.subscribe('go.search', () => changed++)
  const initial = commands.getSnapshot('go.search')
  assert.equal(initial, undefined)
  const dispose = commands.register(Symbol(), [{ id: 'go.search', run: () => {} }])
  assert.notEqual(commands.getSnapshot('go.search'), initial)
  assert.equal(changed, 1)
  dispose()
  assert.equal(commands.execute('go.search'), false)
  assert.equal(changed, 2)
  unsubscribe()
  commands.register(Symbol(), [])
  assert.equal(changed, 2)
})

test('unrelated command updates and replacement handlers do not redraw a command item', () => {
  const commands = new WorkbenchCommands()
  const owner = Symbol()
  let called = 0
  commands.register(owner, [{ id: 'go.search', run: () => called++ }])
  const initial = commands.getSnapshot('go.search')
  let changed = 0
  commands.subscribe('go.search', () => changed++)
  commands.register(Symbol(), [{ id: 'edit.undo', enabled: false, run: () => {} }])
  commands.register(owner, [{ id: 'go.search', run: () => (called += 2) }])
  assert.equal(commands.getSnapshot('go.search'), initial)
  assert.equal(changed, 0)
  commands.execute('go.search')
  assert.equal(called, 2)
  commands.register(owner, [{ id: 'go.search', enabled: false, run: () => {} }])
  assert.equal(changed, 1)
})
