import type { WorkbenchCommandId } from '../workbenchCommandDefinitions.ts'
import { matchesDialogContext, type WhenContext } from './whenConditions.ts'

export type KeybindingPlatform = 'mac' | 'win' | 'linux'
export type KeybindingSource = 'default' | 'user'
export type KeybindingCommand = WorkbenchCommandId | `-${WorkbenchCommandId}`

export interface KeybindingRule {
  /** Single key chord or two-chord sequence separated by a space (e.g. `ctrl+w`, `ctrl+shift+k m`). */
  key: string
  /** Optional platform-specific key override for macOS. */
  mac?: string
  /** Optional platform-specific key override for Windows. */
  win?: string
  /** Optional platform-specific key override for Linux. */
  linux?: string
  /** Command ID to run, or `-commandId` to remove an earlier binding. */
  command: KeybindingCommand
  /** Optional VS Code-style `when` condition. */
  when?: string
  /**
   * Whether the host/browser handles this shortcut natively (e.g. copy/paste/undo).
   * Native bindings are shown in menus/tooltips and participate in overrides,
   * but are not intercepted by the workbench keydown dispatcher.
   */
  native?: boolean
}

export interface KeyChord {
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
  /** Canonical lowercase key token (e.g. `a`, `5`, `` ` ``, `\`, `pageup`, `left`). */
  key: string
}

export interface CompiledKeybinding {
  chords: readonly KeyChord[]
  normalizedKey: string
  command: WorkbenchCommandId
  remove: boolean
  when?: string
  native: boolean
  source: KeybindingSource
}

export interface KeyEventLike {
  key: string
  code: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  repeat: boolean
  isComposing?: boolean
  keyCode?: number
  timeStamp: number
  getModifierState?: (key: string) => boolean
}

const bareModifierKeys = new Set(['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'OS', 'Dead'])

const keyAliases: Record<string, string> = {
  arrowleft: 'left',
  arrowright: 'right',
  arrowup: 'up',
  arrowdown: 'down',
  backquote: '`',
  backslash: '\\',
  bracketleft: '[',
  bracketright: ']',
  comma: ',',
  return: 'enter',
  esc: 'escape',
  ' ': 'space'
}

const codeToCanonicalKey: Record<string, string> = {
  Backquote: '`',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Minus: '-',
  Equal: '=',
  Backspace: 'backspace',
  Tab: 'tab',
  Enter: 'enter',
  Escape: 'escape',
  Space: 'space',
  PageUp: 'pageup',
  PageDown: 'pagedown',
  Home: 'home',
  End: 'end',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down'
}

const displayKeyLabels: Record<string, string> = {
  backspace: 'Backspace',
  tab: 'Tab',
  enter: 'Enter',
  escape: 'Esc',
  space: 'Space',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End',
  left: 'Left',
  right: 'Right',
  up: 'Up',
  down: 'Down'
}

const ariaKeyLabels: Record<string, string> = {
  backspace: 'Backspace',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  tab: 'Tab',
  enter: 'Enter',
  escape: 'Escape',
  space: 'Space',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End'
}

/** Detects the current OS platform for keybinding resolution. */
export function currentKeybindingPlatform(): KeybindingPlatform {
  const platform = typeof navigator === 'undefined' ? '' : navigator.platform
  if (platform.startsWith('Mac')) return 'mac'
  if (platform.startsWith('Win')) return 'win'
  return 'linux'
}

function asciiCharFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  return null
}

function canonicalizeKeyToken(raw: string): string {
  const lower = raw.toLowerCase()
  return keyAliases[lower] ?? lower
}

export function isBareModifierKey(key: string): boolean {
  return bareModifierKeys.has(key)
}

/** Whether the event is part of an active IME composition or dead-key sequence. */
export function isComposingEvent(event: KeyEventLike): boolean {
  return Boolean(
    event.isComposing || event.key === 'Process' || event.key === 'Dead' || event.keyCode === 229
  )
}

/**
 * Whether the event is typing a character via AltGr (Right Alt, reported as Ctrl+Alt on Windows).
 * Leaves Polish and other international AltGr characters untouched while preserving real Ctrl+Alt shortcuts.
 */
export function isAltGrEvent(event: KeyEventLike): boolean {
  if (event.getModifierState?.('AltGraph')) return true
  if (!event.ctrlKey || !event.altKey || event.metaKey) return false
  if (event.key.length !== 1) return false
  const codeChar = asciiCharFromCode(event.code)
  if (codeChar) return event.key.toLowerCase() !== codeChar
  return event.key.charCodeAt(0) > 0x7f
}

/** Parses one chord (e.g. `ctrl+shift+k`) into its normalized representation. */
export function parseKeyChord(input: string): KeyChord | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  let ctrl = false
  let alt = false
  let shift = false
  let meta = false
  const parts = trimmed.split('+')
  const keyParts: string[] = []
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]
    // Preserve literal `+` when written as `ctrl++`.
    if (part === '' && index === parts.length - 1 && parts[index - 1] === '') {
      keyParts.push('+')
      continue
    }
    if (part === '') continue
    const lower = part.toLowerCase()
    if (lower === 'ctrl' || lower === 'control') ctrl = true
    else if (lower === 'alt' || lower === 'option' || lower === 'opt') alt = true
    else if (lower === 'shift') shift = true
    else if (lower === 'cmd' || lower === 'meta' || lower === 'super') meta = true
    else keyParts.push(canonicalizeKeyToken(part))
  }
  if (keyParts.length !== 1) return null
  return { ctrl, alt, shift, meta, key: keyParts[0] }
}

/** Parses a single chord or space-separated two-chord sequence. */
export function parseKeySequence(input: string): KeyChord[] | null {
  const segments = input.trim().split(/\s+/).filter(Boolean)
  if (segments.length === 0 || segments.length > 2) return null
  const chords: KeyChord[] = []
  for (const segment of segments) {
    const parsed = parseKeyChord(segment)
    if (!parsed) return null
    chords.push(parsed)
  }
  return chords
}

function serializeChord(chord: KeyChord): string {
  const parts: string[] = []
  if (chord.ctrl) parts.push('ctrl')
  if (chord.alt) parts.push('alt')
  if (chord.shift) parts.push('shift')
  if (chord.meta) parts.push('cmd')
  parts.push(chord.key)
  return parts.join('+')
}

function serializeSequence(chords: readonly KeyChord[]): string {
  return chords.map(serializeChord).join(' ')
}

function sameChord(a: KeyChord, b: KeyChord): boolean {
  return (
    a.ctrl === b.ctrl &&
    a.alt === b.alt &&
    a.shift === b.shift &&
    a.meta === b.meta &&
    a.key === b.key
  )
}

export function eventToChord(event: KeyEventLike): KeyChord | null {
  if (bareModifierKeys.has(event.key)) return null
  const fromCode =
    asciiCharFromCode(event.code) ??
    codeToCanonicalKey[event.code] ??
    (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code) ? event.code.toLowerCase() : null)
  const key = fromCode ?? (event.key ? canonicalizeKeyToken(event.key) : '')
  if (!key) return null
  return {
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
    key
  }
}

function platformKeyForRule(rule: KeybindingRule, platform: KeybindingPlatform): string {
  if (platform === 'mac' && rule.mac !== undefined) return rule.mac
  if (platform === 'win' && rule.win !== undefined) return rule.win
  if (platform === 'linux' && rule.linux !== undefined) return rule.linux
  return rule.key
}

function normalizeWhen(when: string | undefined): string {
  return (when ?? '').trim().replace(/\s+/g, ' ')
}

/**
 * Resolves platform defaults together with user overrides into an ordered list of compiled bindings.
 * Follows VS Code rules: user rules follow defaults, later rules win, and `-command` removes bindings.
 */
export function compileKeybindings(
  defaults: readonly KeybindingRule[],
  overrides: readonly KeybindingRule[],
  platform: KeybindingPlatform
): CompiledKeybinding[] {
  const combined: Array<{ rule: KeybindingRule; source: KeybindingSource }> = [
    ...defaults.map((rule) => ({ rule, source: 'default' as const })),
    ...overrides.map((rule) => ({ rule, source: 'user' as const }))
  ]
  const compiled: CompiledKeybinding[] = []
  for (const { rule, source } of combined) {
    const rawKey = platformKeyForRule(rule, platform).trim()
    const remove = rule.command.startsWith('-')
    const command = (remove ? rule.command.slice(1) : rule.command) as WorkbenchCommandId
    if (!rawKey) {
      if (remove) {
        for (let index = compiled.length - 1; index >= 0; index--) {
          if (compiled[index].command === command && !compiled[index].remove) {
            compiled.splice(index, 1)
          }
        }
      }
      continue
    }
    const chords = parseKeySequence(rawKey)
    if (!chords) continue
    const normalizedKey = serializeSequence(chords)
    if (remove) {
      const normalizedRuleWhen = normalizeWhen(rule.when)
      let removedAny = false
      for (let index = compiled.length - 1; index >= 0; index--) {
        const entry = compiled[index]
        if (entry.remove || entry.command !== command || entry.normalizedKey !== normalizedKey)
          continue
        if (!normalizedRuleWhen || normalizeWhen(entry.when) === normalizedRuleWhen) {
          compiled.splice(index, 1)
          removedAny = true
        }
      }
      // Keep conditional removals that narrow a broader binding so dispatch evaluates them at runtime.
      if (normalizedRuleWhen && !removedAny) {
        compiled.push({
          chords,
          normalizedKey,
          command,
          remove: true,
          when: rule.when,
          native: false,
          source
        })
      }
      continue
    }
    compiled.push({
      chords,
      normalizedKey,
      command,
      remove: false,
      when: rule.when,
      native: Boolean(rule.native),
      source
    })
  }
  return compiled
}

function findMatchingBinding(
  bindings: readonly CompiledKeybinding[],
  matchesChords: (chords: readonly KeyChord[]) => boolean,
  context: WhenContext,
  accept?: (binding: CompiledKeybinding) => boolean
): CompiledKeybinding | null {
  const suppressed = new Set<WorkbenchCommandId>()
  for (let index = bindings.length - 1; index >= 0; index--) {
    const binding = bindings[index]
    if (!matchesChords(binding.chords)) continue
    if (!matchesDialogContext(binding.when, context)) continue
    if (binding.remove) {
      suppressed.add(binding.command)
      continue
    }
    if (suppressed.has(binding.command)) continue
    if (!accept || accept(binding)) return binding
  }
  return null
}

export function matchSequence(
  bindings: readonly CompiledKeybinding[],
  sequence: readonly KeyChord[],
  context: WhenContext
): CompiledKeybinding | null {
  return findMatchingBinding(
    bindings,
    (chords) =>
      chords.length === sequence.length &&
      chords.every((chord, pos) => sameChord(chord, sequence[pos])),
    context
  )
}

export function hasMatchingChordPrefix(
  bindings: readonly CompiledKeybinding[],
  firstChord: KeyChord,
  context: WhenContext,
  isEnabled?: (id: WorkbenchCommandId) => boolean
): boolean {
  return (
    findMatchingBinding(
      bindings,
      (chords) => chords.length === 2 && sameChord(chords[0], firstChord),
      context,
      isEnabled ? (binding) => isEnabled(binding.command) : undefined
    ) !== null
  )
}

/** Finds the single winning non-chord binding for a keyboard event in the given context. */
export function resolveKeybinding(
  bindings: readonly CompiledKeybinding[],
  event: KeyEventLike,
  context: WhenContext
): CompiledKeybinding | null {
  if (isComposingEvent(event) || isAltGrEvent(event)) return null
  const chord = eventToChord(event)
  if (!chord) return null
  return matchSequence(bindings, [chord], context)
}

function formatKeyToken(token: string): string {
  if (displayKeyLabels[token]) return displayKeyLabels[token]
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(token)) return token.toUpperCase()
  if (token.length === 1 && /[a-z]/.test(token)) return token.toUpperCase()
  return token
}

function formatChord(chord: KeyChord, platform: KeybindingPlatform): string {
  const keyLabel = formatKeyToken(chord.key)
  if (platform === 'mac') {
    if (chord.ctrl && !chord.meta && !chord.alt && !chord.shift) return `Ctrl+${keyLabel}`
    const prefix = `${chord.ctrl ? '⌃' : ''}${chord.alt ? '⌥' : ''}${chord.shift ? '⇧' : ''}${chord.meta ? '⌘' : ''}`
    return `${prefix}${keyLabel}`
  }
  const parts: string[] = []
  if (chord.ctrl) parts.push('Ctrl')
  if (chord.alt) parts.push('Alt')
  if (chord.shift) parts.push('Shift')
  if (chord.meta) parts.push('Meta')
  parts.push(keyLabel)
  return parts.join('+')
}

/** Formats a key sequence string for menus and tooltips on the target platform. */
export function formatKeybinding(key: string, platform: KeybindingPlatform): string {
  const chords = parseKeySequence(key)
  if (!chords) return key
  return chords.map((chord) => formatChord(chord, platform)).join(' ')
}

/** Formats a key sequence for the WAI-ARIA `aria-keyshortcuts` attribute. */
export function formatAriaKeyshortcuts(key: string): string | undefined {
  const chords = parseKeySequence(key)
  if (!chords) return undefined
  return chords
    .map((chord) => {
      const parts: string[] = []
      if (chord.ctrl) parts.push('Control')
      if (chord.alt) parts.push('Alt')
      if (chord.shift) parts.push('Shift')
      if (chord.meta) parts.push('Meta')
      const token =
        ariaKeyLabels[chord.key] ??
        (chord.key.length === 1 && /[a-z]/.test(chord.key)
          ? chord.key.toUpperCase()
          : formatKeyToken(chord.key))
      parts.push(token)
      return parts.join('+')
    })
    .join(' ')
}

/** Returns the effective raw normalized key string for a command (last user override, else first default). */
export function getEffectiveRawKeybinding(
  bindings: readonly CompiledKeybinding[],
  command: WorkbenchCommandId
): string | undefined {
  for (let index = bindings.length - 1; index >= 0; index--) {
    const binding = bindings[index]
    if (!binding.remove && binding.source === 'user' && binding.command === command) {
      return binding.normalizedKey
    }
  }
  const firstDefault = bindings.find(
    (binding) => !binding.remove && binding.source === 'default' && binding.command === command
  )
  return firstDefault?.normalizedKey
}

/** Returns the formatted effective shortcut label for menus and tooltips. */
export function getEffectiveKeybinding(
  bindings: readonly CompiledKeybinding[],
  command: WorkbenchCommandId,
  platform: KeybindingPlatform
): string | undefined {
  const raw = getEffectiveRawKeybinding(bindings, command)
  return raw ? formatKeybinding(raw, platform) : undefined
}
