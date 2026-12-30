import assert from 'node:assert/strict'
import test from 'node:test'
import { KeybindingDispatcher } from '../../src/renderer/src/components/workbench/keybindings/KeybindingDispatcher.ts'
import {
  compileKeybindings,
  formatAriaKeyshortcuts,
  formatKeybinding,
  getEffectiveKeybinding,
  isAltGrEvent,
  isComposingEvent,
  resolveKeybinding,
  type KeyEventLike,
  type KeybindingRule
} from '../../src/renderer/src/components/workbench/keybindings/keybindings.ts'
import { defaultKeybindings } from '../../src/renderer/src/components/workbench/keybindings/defaultKeybindings.ts'
import {
  emptyWhenContext,
  evaluateWhen,
  whenContextKeys,
  type WhenContext
} from '../../src/renderer/src/components/workbench/keybindings/whenConditions.ts'

function context(overrides: Partial<WhenContext> = {}): WhenContext {
  return { ...emptyWhenContext, ...overrides }
}

function keyEvent(overrides: Partial<KeyEventLike> = {}): KeyEventLike {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    timeStamp: 1000,
    ...overrides
  }
}

test('whenConditions exposes required Cubit and focus context keys', () => {
  for (const key of [
    'editorFocus',
    'textInputFocus',
    'terminalFocus',
    'dialogOpen',
    'activeWorkItem',
    'runningAgent'
  ] as const) {
    assert.ok(whenContextKeys.includes(key), `expected ${key} in whenContextKeys`)
  }
})

test('evaluateWhen handles omitted conditions, keys, negation, boolean logic and parentheses', () => {
  assert.equal(evaluateWhen(undefined, context()), true)
  assert.equal(evaluateWhen('', context()), true)
  assert.equal(evaluateWhen('   ', context()), true)
  assert.equal(evaluateWhen('terminalFocus', context({ terminalFocus: true })), true)
  assert.equal(evaluateWhen('terminalFocus', context({ terminalFocus: false })), false)
  assert.equal(evaluateWhen('!terminalFocus', context({ terminalFocus: false })), true)
  assert.equal(evaluateWhen('!terminalFocus', context({ terminalFocus: true })), false)
  assert.equal(evaluateWhen('editorFocus && !textInputFocus', context({ editorFocus: true })), true)
  assert.equal(
    evaluateWhen(
      'editorFocus && !textInputFocus',
      context({ editorFocus: true, textInputFocus: true })
    ),
    false
  )
  assert.equal(
    evaluateWhen(
      'activeWorkItem || runningAgent && !dialogOpen',
      context({ activeWorkItem: true, dialogOpen: true })
    ),
    true
  )
  assert.equal(
    evaluateWhen(
      '(activeWorkItem || runningAgent) && !dialogOpen',
      context({ activeWorkItem: true, dialogOpen: true })
    ),
    false
  )
  assert.equal(evaluateWhen('unknownKey', context({ editorFocus: true })), false)
  assert.equal(evaluateWhen('!unknownKey', context()), true)
  assert.equal(evaluateWhen('true', context()), true)
  assert.equal(evaluateWhen('false', context()), false)
  assert.equal(evaluateWhen('editorFocus &&', context({ editorFocus: true })), false)
  assert.equal(evaluateWhen('(editorFocus', context({ editorFocus: true })), false)
})

test('last matching binding wins and two matching bindings execute exactly one command', () => {
  const rules: KeybindingRule[] = [
    { key: 'ctrl+p', command: 'go.search' },
    { key: 'ctrl+p', command: 'file.settings', when: 'activeWorkItem' }
  ]
  const compiled = compileKeybindings(rules, [], 'win')
  const executed: string[] = []
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: (id) => {
      executed.push(id)
      return true
    },
    isRepeatable: () => false
  })

  const press = keyEvent({ key: 'p', code: 'KeyP', ctrlKey: true })
  const outcome = dispatcher.dispatch(press, context({ activeWorkItem: true }))
  assert.equal(outcome.handled, true)
  assert.deepEqual(executed, ['file.settings'])

  executed.length = 0
  dispatcher.dispatch(press, context({ activeWorkItem: false }))
  assert.deepEqual(executed, ['go.search'])
})

test('removal rules unbind matching defaults unconditionally or conditionally', () => {
  const defaults: KeybindingRule[] = [
    { key: 'ctrl+w', command: 'file.close' },
    { key: 'ctrl+f4', command: 'file.close' },
    { key: 'ctrl+p', command: 'go.search' }
  ]
  const overrides: KeybindingRule[] = [
    { key: 'ctrl+w', command: '-file.close' },
    { key: 'ctrl+p', command: '-go.search', when: 'terminalFocus' }
  ]
  const compiled = compileKeybindings(defaults, overrides, 'win')

  // Unconditional removal removes ctrl+w and falls back to ctrl+f4 for effective display.
  assert.equal(
    resolveKeybinding(compiled, keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true }), context()),
    null
  )
  assert.equal(getEffectiveKeybinding(compiled, 'file.close', 'win'), 'Ctrl+F4')

  // Conditional removal blocks go.search in terminal, keeps it outside terminal.
  assert.equal(
    resolveKeybinding(
      compiled,
      keyEvent({ key: 'p', code: 'KeyP', ctrlKey: true }),
      context({ terminalFocus: true })
    ),
    null
  )
  assert.equal(
    resolveKeybinding(compiled, keyEvent({ key: 'p', code: 'KeyP', ctrlKey: true }), context())
      ?.command,
    'go.search'
  )
})

test('user overrides replace effective display keys and platform defaults resolve per OS', () => {
  const winCompiled = compileKeybindings(defaultKeybindings, [], 'win')
  const macCompiled = compileKeybindings(defaultKeybindings, [], 'mac')

  assert.equal(getEffectiveKeybinding(winCompiled, 'file.close', 'win'), 'Ctrl+W')
  assert.equal(getEffectiveKeybinding(macCompiled, 'file.close', 'mac'), '⌘W')
  assert.equal(getEffectiveKeybinding(winCompiled, 'view.support', 'win'), 'Ctrl+Alt+B')
  assert.equal(getEffectiveKeybinding(macCompiled, 'view.support', 'mac'), '⌥⌘B')
  assert.equal(getEffectiveKeybinding(winCompiled, 'view.terminal', 'win'), 'Ctrl+`')
  assert.equal(getEffectiveKeybinding(macCompiled, 'view.terminal', 'mac'), 'Ctrl+`')
  assert.equal(getEffectiveKeybinding(macCompiled, 'go.nextTab', 'mac'), 'Ctrl+Tab')
  assert.equal(
    resolveKeybinding(macCompiled, keyEvent({ key: 'Tab', code: 'Tab', metaKey: true }), context()),
    null
  )
  assert.equal(
    resolveKeybinding(
      macCompiled,
      keyEvent({ key: 'W', code: 'KeyW', ctrlKey: true, shiftKey: true }),
      context({ terminalFocus: true })
    )?.command,
    'terminal.close'
  )
  assert.equal(
    resolveKeybinding(
      macCompiled,
      keyEvent({ key: 'W', code: 'KeyW', metaKey: true, shiftKey: true }),
      context({ terminalFocus: true })
    )?.command,
    'terminal.close'
  )
  assert.equal(formatAriaKeyshortcuts('ctrl+p'), 'Control+P')
  assert.equal(formatAriaKeyshortcuts('cmd+p'), 'Meta+P')
  assert.equal(formatKeybinding('ctrl+shift+k m', 'win'), 'Ctrl+Shift+K M')

  const overridden = compileKeybindings(
    defaultKeybindings,
    [{ key: 'ctrl+q', command: 'file.close' }],
    'win'
  )
  assert.equal(getEffectiveKeybinding(overridden, 'file.close', 'win'), 'Ctrl+Q')
})

test('holding a key never repeats closing or launching, while moving through tabs may repeat', () => {
  const compiled = compileKeybindings(defaultKeybindings, [], 'win')
  const executed: string[] = []
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: (id) => {
      executed.push(id)
      return true
    },
    isRepeatable: (id) => id === 'go.nextTab'
  })

  // Hold Ctrl+W: initial press closes once, held repeats are consumed without executing again.
  const closeInitial = dispatcher.dispatch(
    keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true, repeat: false }),
    context()
  )
  const closeRepeat1 = dispatcher.dispatch(
    keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true, repeat: true }),
    context()
  )
  const closeRepeat2 = dispatcher.dispatch(
    keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true, repeat: true }),
    context()
  )
  assert.equal(closeInitial.handled, true)
  assert.equal(closeRepeat1.handled, true)
  assert.equal(closeRepeat2.handled, true)
  assert.deepEqual(executed, ['file.close'])

  // Hold Ctrl+Tab: repeatable command runs on repeat too.
  executed.length = 0
  dispatcher.dispatch(
    keyEvent({ key: 'Tab', code: 'Tab', ctrlKey: true, repeat: false }),
    context()
  )
  dispatcher.dispatch(keyEvent({ key: 'Tab', code: 'Tab', ctrlKey: true, repeat: true }), context())
  assert.deepEqual(executed, ['go.nextTab', 'go.nextTab'])
})

test('Polish AltGr characters and IME composition never trigger commands', () => {
  const compiled = compileKeybindings(
    [
      ...defaultKeybindings,
      { key: 'ctrl+alt+a', command: 'file.close' },
      { key: 'ctrl+alt+e', command: 'file.close' },
      { key: 'ctrl+alt+l', command: 'file.close' },
      { key: 'ctrl+alt+s', command: 'file.close' }
    ],
    [],
    'win'
  )
  const executed: string[] = []
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: (id) => {
      executed.push(id)
      return true
    },
    isRepeatable: () => false
  })

  const polishKeys: Array<[string, string]> = [
    ['ą', 'KeyA'],
    ['ę', 'KeyE'],
    ['ł', 'KeyL'],
    ['ś', 'KeyS']
  ]
  for (const [char, code] of polishKeys) {
    const winAltGr = keyEvent({ key: char, code, ctrlKey: true, altKey: true })
    assert.equal(isAltGrEvent(winAltGr), true, `Windows Ctrl+Alt ${char}`)
    assert.equal(dispatcher.dispatch(winAltGr, context({ textInputFocus: true })).handled, false)

    const modifierStateAltGr = keyEvent({
      key: char,
      code,
      ctrlKey: true,
      altKey: true,
      getModifierState: (mod) => mod === 'AltGraph'
    })
    assert.equal(isAltGrEvent(modifierStateAltGr), true)
    assert.equal(
      dispatcher.dispatch(modifierStateAltGr, context({ terminalFocus: true })).handled,
      false
    )
  }

  // Genuine Ctrl+Alt+B is NOT AltGr and still toggles Right Sidebar.
  const rightSidebar = keyEvent({ key: 'b', code: 'KeyB', ctrlKey: true, altKey: true })
  assert.equal(isAltGrEvent(rightSidebar), false)
  assert.equal(dispatcher.dispatch(rightSidebar, context()).handled, true)
  assert.deepEqual(executed, ['view.support'])

  // IME composition events are ignored.
  executed.length = 0
  const composing = keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true, isComposing: true })
  assert.equal(isComposingEvent(composing), true)
  assert.equal(dispatcher.dispatch(composing, context()).handled, false)
  assert.equal(
    dispatcher.dispatch(keyEvent({ key: 'Process', code: 'KeyW', ctrlKey: true }), context())
      .handled,
    false
  )
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true, keyCode: 229 }),
      context()
    ).handled,
    false
  )
  assert.deepEqual(executed, [])
})

test('dialogs block workbench shortcuts unless a binding explicitly targets dialogOpen', () => {
  const compiled = compileKeybindings(
    [...defaultKeybindings, { key: 'ctrl+enter', command: 'run.accept', when: 'dialogOpen' }],
    [],
    'win'
  )
  const executed: string[] = []
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: (id) => {
      executed.push(id)
      return true
    },
    isRepeatable: () => false
  })

  // Ctrl+W does not close tabs behind an open dialog.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true }),
      context({ dialogOpen: true })
    ).handled,
    false
  )
  // Dialog-scoped binding runs while dialog is open.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'Enter', code: 'Enter', ctrlKey: true }),
      context({ dialogOpen: true })
    ).handled,
    true
  )
  assert.deepEqual(executed, ['run.accept'])
})

test('shortcut recording captures every key without running workbench commands', () => {
  const compiled = compileKeybindings(defaultKeybindings, [], 'win')
  const executed: string[] = []
  const recorded: string[] = []
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: (id) => {
      executed.push(id)
      return true
    },
    isRepeatable: () => false
  })

  const stopRecording = dispatcher.captureShortcut((event) => recorded.push(event.key))
  const outcome = dispatcher.dispatch(
    keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true }),
    context()
  )
  assert.equal(outcome.handled, true)
  assert.equal(outcome.recorded, true)
  assert.deepEqual(recorded, ['w'])
  assert.deepEqual(executed, [])

  stopRecording()
  dispatcher.dispatch(keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true }), context())
  assert.deepEqual(executed, ['file.close'])
})

test('native editing keys pass through untouched while terminal shortcuts and chords dispatch cleanly', () => {
  const compiled = compileKeybindings(defaultKeybindings, [], 'win')
  const executed: string[] = []
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: (id) => {
      executed.push(id)
      return true
    },
    isRepeatable: () => false
  })

  // Native copy/paste/undo/select all pass through untouched.
  for (const [key, code] of [
    ['c', 'KeyC'],
    ['v', 'KeyV'],
    ['z', 'KeyZ'],
    ['a', 'KeyA']
  ]) {
    assert.equal(
      dispatcher.dispatch(keyEvent({ key, code, ctrlKey: true }), context({ textInputFocus: true }))
        .handled,
      false
    )
  }
  assert.deepEqual(executed, [])

  // Ctrl+Shift+W closes terminal when terminalFocus is true, and does NOT close a tab outside terminal.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'W', code: 'KeyW', ctrlKey: true, shiftKey: true }),
      context({ terminalFocus: true })
    ).handled,
    true
  )
  assert.deepEqual(executed, ['terminal.close'])

  executed.length = 0
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'W', code: 'KeyW', ctrlKey: true, shiftKey: true }),
      context({ editorFocus: true })
    ).handled,
    false
  )
  assert.deepEqual(executed, [])

  // Ctrl+Shift+K in terminal clears immediately; outside terminal starts a two-key chord.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, timeStamp: 100 }),
      context({ terminalFocus: true })
    ).handled,
    true
  )
  assert.deepEqual(executed, ['terminal.clear'])

  executed.length = 0
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, timeStamp: 200 }),
      context({ editorFocus: true })
    ).handled,
    true
  )
  assert.deepEqual(executed, [])
  // Bare modifier between chord keys does not cancel the chord.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'Shift', code: 'ShiftLeft', shiftKey: true, timeStamp: 250 }),
      context({ editorFocus: true })
    ).handled,
    false
  )
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'Enter', code: 'Enter', shiftKey: true, timeStamp: 300 }),
      context({ editorFocus: true })
    ).handled,
    true
  )
  assert.deepEqual(executed, ['view.pinTab'])
})

test('shifted symbol/digit codes, chord timeout and Alt+Arrow text-input protection work accurately', () => {
  const compiled = compileKeybindings(defaultKeybindings, [], 'win')
  const executed: string[] = []
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: (id) => {
      executed.push(id)
      return true
    },
    isRepeatable: () => false
  })

  // Shifted digit/punctuation keys resolve by physical code even when event.key is shifted.
  dispatcher.dispatch(
    keyEvent({ key: '%', code: 'Digit5', ctrlKey: true, shiftKey: true }),
    context({ terminalOpen: true })
  )
  dispatcher.dispatch(
    keyEvent({ key: '~', code: 'Backquote', ctrlKey: true, shiftKey: true }),
    context()
  )
  dispatcher.dispatch(
    keyEvent({ key: '{', code: 'BracketLeft', ctrlKey: true, shiftKey: true }),
    context({ terminalFocus: true })
  )
  assert.deepEqual(executed, ['terminal.split', 'terminal.new', 'terminal.previousPane'])

  // Ctrl+W does not close tabs while focus is in the terminal (passes through to the shell).
  executed.length = 0
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'w', code: 'KeyW', ctrlKey: true }),
      context({ terminalFocus: true })
    ).handled,
    false
  )
  assert.deepEqual(executed, [])

  // Alt+ArrowLeft leaves text inputs and supporting tabs alone, switches tabs elsewhere.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }),
      context({ textInputFocus: true })
    ).handled,
    false
  )
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }),
      context({ supportingTabsFocus: true })
    ).handled,
    false
  )
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }),
      context({ editorFocus: true })
    ).handled,
    true
  )
  assert.deepEqual(executed, ['go.previousTab'])

  // Chord expires after timeout so typing M later does not maximize the group.
  executed.length = 0
  dispatcher.dispatch(
    keyEvent({ key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, timeStamp: 1000 }),
    context({ editorFocus: true })
  )
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'm', code: 'KeyM', timeStamp: 3500 }),
      context({ editorFocus: true })
    ).handled,
    false
  )
  assert.deepEqual(executed, [])
})

test('disabled non-terminal commands do not swallow keys while disabled terminal shortcuts stay contained', () => {
  const compiled = compileKeybindings(defaultKeybindings, [], 'win')
  const dispatcher = new KeybindingDispatcher(compiled, {
    execute: () => false,
    isRepeatable: () => false,
    isEnabled: () => false
  })

  // Disabled global/editor command passes through without swallowing the keystroke.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'j', code: 'KeyJ', ctrlKey: true }),
      context({ editorFocus: true })
    ).handled,
    false
  )

  // Disabled terminal-focused command stays contained so escape sequences do not leak to the shell.
  assert.equal(
    dispatcher.dispatch(
      keyEvent({ key: 'PageUp', code: 'PageUp', ctrlKey: true }),
      context({ terminalFocus: true })
    ).handled,
    true
  )
})
