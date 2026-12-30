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

test('run.stop defines VS Code platform shortcuts and matches exact modifiers only while running', () => {
  const winCommands = new WorkbenchCommands('win')
  const macCommands = new WorkbenchCommands('mac')
  assert.equal(winCommands.getShortcut('run.stop'), 'Alt+Backspace')
  assert.equal(macCommands.getShortcut('run.stop'), 'Ctrl+Esc')

  let winStops = 0
  let macStops = 0
  winCommands.register(Symbol(), [{ id: 'run.stop', run: () => winStops++ }])
  macCommands.register(Symbol(), [{ id: 'run.stop', run: () => macStops++ }])

  const running = {
    editorFocus: true,
    textInputFocus: false,
    terminalFocus: false,
    terminalOpen: false,
    supportingTabsFocus: false,
    dialogOpen: false,
    activeWorkItem: false,
    runningAgent: true
  }
  const idle = { ...running, runningAgent: false }
  const base = {
    key: 'Backspace',
    code: 'Backspace',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    timeStamp: 100
  }

  assert.equal(winCommands.dispatchKey({ ...base, altKey: true }, idle).handled, false)
  assert.equal(
    winCommands.dispatchKey({ ...base, altKey: true, ctrlKey: true }, running).handled,
    false
  )
  assert.equal(
    winCommands.dispatchKey({ ...base, altKey: true, shiftKey: true }, running).handled,
    false
  )
  assert.equal(
    winCommands.dispatchKey({ ...base, altKey: true, isComposing: true }, running).handled,
    false
  )
  assert.equal(
    winCommands.dispatchKey({ ...base, key: 'Escape', code: 'Escape', ctrlKey: true }, running)
      .handled,
    false
  )
  assert.equal(winCommands.dispatchKey({ ...base, altKey: true }, running).handled, true)
  assert.equal(
    winCommands.dispatchKey({ ...base, altKey: true, repeat: true }, running).handled,
    true
  )
  assert.equal(winStops, 1)

  assert.equal(
    macCommands.dispatchKey({ ...base, key: 'Escape', code: 'Escape', metaKey: true }, running)
      .handled,
    false
  )
  assert.equal(macCommands.dispatchKey({ ...base, altKey: true }, running).handled, false)
  assert.equal(
    macCommands.dispatchKey({ ...base, key: 'Escape', code: 'Escape', ctrlKey: true }, running)
      .handled,
    true
  )
  assert.equal(
    macCommands.dispatchKey(
      { ...base, key: 'Escape', code: 'Escape', ctrlKey: true, repeat: true },
      running
    ).handled,
    true
  )
  assert.equal(macStops, 1)
})

test('registry exposes command categories, effective shortcuts and updates when overrides change', () => {
  const commands = new WorkbenchCommands('win')
  assert.equal(commands.getDefinition('file.close').category, 'File')
  assert.equal(commands.getDefinition('go.nextTab').repeatable, true)
  assert.equal(commands.getDefinition('file.close').repeatable ?? false, false)
  assert.equal(commands.getShortcut('file.close'), 'Ctrl+W')
  assert.equal(commands.getAriaKeyshortcuts('go.search'), 'Control+P')

  let keybindingUpdates = 0
  const unsubscribe = commands.subscribeKeybindings(() => keybindingUpdates++)
  commands.setKeybindingOverrides([{ key: 'ctrl+q', command: 'file.close' }])
  assert.equal(keybindingUpdates, 1)
  assert.equal(commands.getShortcut('file.close'), 'Ctrl+Q')

  commands.setKeybindingOverrides([
    { key: 'ctrl+w', command: '-file.close' },
    { key: 'ctrl+f4', command: '-file.close' }
  ])
  assert.equal(keybindingUpdates, 2)
  assert.equal(commands.getShortcut('file.close'), undefined)
  unsubscribe()
})

test('registry dispatches keyboard events against registered handlers and availability', () => {
  const commands = new WorkbenchCommands('win')
  const ran: string[] = []
  commands.register(Symbol(), [
    { id: 'file.close', run: () => ran.push('file.close') },
    { id: 'terminal.close', run: () => ran.push('terminal.close') }
  ])

  commands.dispatchKey(
    {
      key: 'W',
      code: 'KeyW',
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      metaKey: false,
      repeat: false,
      timeStamp: 100
    },
    {
      editorFocus: false,
      textInputFocus: false,
      terminalFocus: true,
      terminalOpen: true,
      supportingTabsFocus: false,
      dialogOpen: false,
      activeWorkItem: false,
      runningAgent: false
    }
  )
  assert.deepEqual(ran, ['terminal.close'])
})
