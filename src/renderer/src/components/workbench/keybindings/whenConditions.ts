export const whenContextKeys = [
  'editorFocus',
  'textInputFocus',
  'terminalFocus',
  'terminalOpen',
  'supportingTabsFocus',
  'dialogOpen',
  'activeWorkItem',
  'runningAgent'
] as const

export type WhenContextKey = (typeof whenContextKeys)[number]

export type WhenContext = Record<WhenContextKey, boolean>

export const emptyWhenContext: WhenContext = {
  editorFocus: false,
  textInputFocus: false,
  terminalFocus: false,
  terminalOpen: false,
  supportingTabsFocus: false,
  dialogOpen: false,
  activeWorkItem: false,
  runningAgent: false
}

type Token = { kind: 'and' | 'or' | 'not' | 'lparen' | 'rparen' } | { kind: 'ident'; value: string }

function tokenize(expression: string): Token[] | null {
  const tokens: Token[] = []
  let index = 0
  while (index < expression.length) {
    const ch = expression[index]
    if (/\s/.test(ch)) {
      index++
      continue
    }
    if (expression.startsWith('&&', index)) {
      tokens.push({ kind: 'and' })
      index += 2
      continue
    }
    if (expression.startsWith('||', index)) {
      tokens.push({ kind: 'or' })
      index += 2
      continue
    }
    if (ch === '!') {
      tokens.push({ kind: 'not' })
      index++
      continue
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' })
      index++
      continue
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' })
      index++
      continue
    }
    const match = /^[A-Za-z_][A-Za-z0-9_.-]*/.exec(expression.slice(index))
    if (!match) return null
    tokens.push({ kind: 'ident', value: match[0] })
    index += match[0].length
  }
  return tokens
}

function parseExpression(
  tokens: readonly Token[],
  context: WhenContext
): { value: boolean; ok: boolean } {
  let pos = 0

  const parseOr = (): boolean | null => {
    let left = parseAnd()
    if (left === null) return null
    while (tokens[pos]?.kind === 'or') {
      pos++
      const right = parseAnd()
      if (right === null) return null
      left = left || right
    }
    return left
  }

  const parseAnd = (): boolean | null => {
    let left = parseUnary()
    if (left === null) return null
    while (tokens[pos]?.kind === 'and') {
      pos++
      const right = parseUnary()
      if (right === null) return null
      left = left && right
    }
    return left
  }

  const parseUnary = (): boolean | null => {
    if (tokens[pos]?.kind === 'not') {
      pos++
      const inner = parseUnary()
      return inner === null ? null : !inner
    }
    return parsePrimary()
  }

  const parsePrimary = (): boolean | null => {
    const token = tokens[pos]
    if (!token) return null
    if (token.kind === 'lparen') {
      pos++
      const inner = parseOr()
      if (inner === null || tokens[pos]?.kind !== 'rparen') return null
      pos++
      return inner
    }
    if (token.kind === 'ident') {
      pos++
      if (token.value === 'true') return true
      if (token.value === 'false') return false
      return (context as Record<string, boolean | undefined>)[token.value] === true
    }
    return null
  }

  const result = parseOr()
  if (result === null || pos !== tokens.length) return { value: false, ok: false }
  return { value: result, ok: true }
}

/** Evaluates a VS Code-style `when` condition against the current context. */
export function evaluateWhen(expression: string | undefined, context: WhenContext): boolean {
  const trimmed = expression?.trim()
  if (!trimmed) return true
  const tokens = tokenize(trimmed)
  if (!tokens || tokens.length === 0) return false
  const parsed = parseExpression(tokens, context)
  return parsed.ok && parsed.value
}

/**
 * Whether a rule explicitly requires an open dialog to match in this context.
 * While a dialog is open, only rules that opt into `dialogOpen` may run.
 */
export function matchesDialogContext(
  expression: string | undefined,
  context: WhenContext
): boolean {
  if (!context.dialogOpen) return evaluateWhen(expression, context)
  if (!expression?.trim()) return false
  return (
    evaluateWhen(expression, context) &&
    !evaluateWhen(expression, { ...context, dialogOpen: false })
  )
}

const textInputSelector =
  'input:not([readonly]):not(:disabled):not([type="button"], [type="checkbox"], [type="color"], [type="file"], [type="hidden"], [type="image"], [type="radio"], [type="range"], [type="reset"], [type="submit"]), textarea:not([readonly]):not(:disabled)'

/** Whether an element is an editable text input or rich text editor (excluding xterm). */
export function isTextInputElement(element: Element | null): boolean {
  if (!element || element.closest('[data-terminal-panel]')) return false
  if (element.closest('[contenteditable="true"], [contenteditable=""]')) return true
  return element.matches(textInputSelector)
}

function isOpenDialog(element: Element): boolean {
  if (element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true') return false
  if (element instanceof HTMLElement) {
    if (element.style.display === 'none' || element.style.visibility === 'hidden') return false
    if (element.style.opacity === '0') return false
  }
  return true
}

/** Resolves an event target (or active element fallback) to its DOM element. */
export function resolveEventElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target
  return document.activeElement instanceof Element ? document.activeElement : null
}

/** Whether a visible modal dialog is currently open. */
export function hasOpenDialog(): boolean {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function')
    return false
  return Array.from(document.querySelectorAll('[role="dialog"]')).some(isOpenDialog)
}

/** Reads focus- and DOM-derived `when` context alongside application state. */
export function readDomWhenContext(
  target: EventTarget | null,
  state: Pick<WhenContext, 'terminalOpen' | 'activeWorkItem' | 'runningAgent'>
): WhenContext {
  const element = resolveEventElement(target)
  const dialogOpen = hasOpenDialog()
  const terminalFocus = !!element?.closest('[data-terminal-panel]')
  const textInputFocus = !terminalFocus && isTextInputElement(element)
  const supportingTabsFocus = !!element?.closest('[data-supporting-tabs]')
  const editorFocus =
    !dialogOpen && !terminalFocus && !!element?.closest('[data-window-region="editor"]')
  return {
    editorFocus,
    textInputFocus,
    terminalFocus,
    terminalOpen: state.terminalOpen,
    supportingTabsFocus,
    dialogOpen,
    activeWorkItem: state.activeWorkItem,
    runningAgent: state.runningAgent
  }
}
