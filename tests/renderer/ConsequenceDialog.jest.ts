import type { ReactNode } from 'react'

interface HookSlot {
  value: unknown
}

const hookSlots: HookSlot[] = []
const effectDeps: (readonly unknown[] | undefined)[] = []
const effectCleanups: ((() => void) | undefined)[] = []
const pendingEffects: { index: number; create: () => void | (() => void) }[] = []
let hookIndex = 0
let effectIndex = 0

jest.mock('react', () => ({
  useEffect: (create: () => void | (() => void), deps?: readonly unknown[]) => {
    const index = effectIndex++
    const prev = effectDeps[index]
    const changed =
      !prev || !deps || prev.length !== deps.length || deps.some((d, i) => !Object.is(d, prev[i]))
    if (changed) {
      effectDeps[index] = deps
      pendingEffects.push({ index, create })
    }
  },
  useRef: (initial: unknown) => {
    const index = hookIndex++
    hookSlots[index] ??= { value: { current: initial } }
    return hookSlots[index].value
  },
  useState: (initial: unknown) => {
    const index = hookIndex++
    hookSlots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
    return [
      hookSlots[index].value,
      (next: unknown) => {
        hookSlots[index].value = typeof next === 'function' ? next(hookSlots[index].value) : next
      }
    ]
  }
}))
jest.mock('react/jsx-runtime', () => ({
  Fragment: 'fragment',
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props })
}))
jest.mock('@mantine/core', () => ({
  Button: 'button',
  Group: 'group',
  Modal: 'modal',
  Stack: 'stack',
  Text: 'text'
}))
jest.mock('@phosphor-icons/react', () => ({
  WarningCircleIcon: 'warning-icon'
}))

import { ConfirmationModal } from '../../src/renderer/src/components/ConfirmationModal'
import {
  ConsequenceDialog,
  type ConsequenceDialogProps
} from '../../src/renderer/src/components/ConsequenceDialog'

interface TestElement {
  type: unknown
  props: Record<string, unknown> & { children?: unknown }
}

interface FakeControl {
  label: string
  isConnected: boolean
  focus: jest.Mock
  onClick?: () => void
}

interface RenderedDialog {
  modal: TestElement
  texts: string[]
  listItems: string[]
  alertTexts: string[]
  cancelButton: TestElement
  confirmButton: TestElement
  elements: TestElement[]
  pressCancel: () => void
  pressConfirm: () => void
  pressEscape: () => void
  clickOutside: () => void
  pressEnter: () => void
}

let activeControl: FakeControl | null = null

function createControl(label: string, isConnected = true): FakeControl {
  const control: FakeControl = {
    label,
    isConnected,
    focus: jest.fn(() => {
      activeControl = control
      Object.assign(globalThis.document, { activeElement: control })
    })
  }
  return control
}

function collectElements(value: unknown): TestElement[] {
  if (Array.isArray(value)) return value.flatMap(collectElements)
  if (!value || typeof value !== 'object' || !('type' in value)) return []
  const element = value as TestElement
  if (typeof element.type === 'function') {
    return collectElements((element.type as (props: unknown) => unknown)(element.props))
  }
  return [element, ...collectElements(element.props.children)]
}

function textOf(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(textOf).join('')
  if (value && typeof value === 'object' && 'props' in value) {
    return textOf((value as TestElement).props.children)
  }
  return ''
}

function flushEffects(): void {
  const batch = pendingEffects.splice(0)
  for (const { index, create } of batch) {
    effectCleanups[index]?.()
    const cleanup = create()
    effectCleanups[index] = typeof cleanup === 'function' ? cleanup : undefined
  }
}

function unmount(): void {
  for (const cleanup of effectCleanups) cleanup?.()
  hookSlots.length = 0
  effectDeps.length = 0
  effectCleanups.length = 0
  pendingEffects.length = 0
}

function renderDialog(overrides: Partial<ConsequenceDialogProps> = {}): RenderedDialog {
  const props: ConsequenceDialogProps = {
    title: 'Delete Conversation',
    objectName: 'Refactor payment webhooks and retries',
    lost: ['All messages in this conversation', 'Unsaved prompt draft'],
    kept: ['Your Git repository files'],
    confirmLabel: 'Delete Conversation',
    onConfirm: async () => null,
    onClose: jest.fn(),
    ...overrides
  }
  hookIndex = 0
  effectIndex = 0
  const tree = collectElements(ConsequenceDialog(props))
  const modal = tree.find(({ type }) => type === 'modal')!
  const buttons = tree.filter(({ type }) => type === 'button')
  const cancelButton = buttons.find(
    ({ props: p }) => p.children === (props.cancelLabel ?? 'Cancel')
  )!
  const confirmButton = buttons.find(({ props: p }) => p.children === props.confirmLabel)!

  const cancelControl = createControl(String(cancelButton.props.children))
  cancelControl.onClick = cancelButton.props.onClick as () => void
  const confirmControl = createControl(String(confirmButton.props.children))
  confirmControl.onClick = confirmButton.props.onClick as () => void

  const cancelRef = cancelButton.props.ref as { current: unknown } | undefined
  if (cancelRef) cancelRef.current = cancelControl

  flushEffects()

  const alertElements = tree.filter(({ props: p }) => p.role === 'alert')

  return {
    modal,
    texts: tree.filter(({ type }) => type === 'text').map(({ props: p }) => textOf(p.children)),
    listItems: tree.filter(({ type }) => type === 'li').map(({ props: p }) => textOf(p.children)),
    alertTexts: alertElements.map((el) => textOf(el)),
    cancelButton,
    confirmButton,
    elements: tree,
    pressCancel: () => {
      if (!cancelButton.props.disabled) (cancelButton.props.onClick as () => void)()
    },
    pressConfirm: () => {
      if (!confirmButton.props.disabled) (confirmButton.props.onClick as () => void)()
    },
    pressEscape: () => {
      if (modal.props.closeOnEscape) (modal.props.onClose as () => void)()
    },
    clickOutside: () => {
      if (modal.props.closeOnClickOutside) (modal.props.onClose as () => void)()
    },
    pressEnter: () => {
      activeControl?.onClick?.()
    }
  }
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

beforeEach(() => {
  unmount()
  activeControl = null
  Object.assign(globalThis, {
    document: {
      activeElement: null,
      body: {}
    }
  })
})

afterEach(() => {
  unmount()
})

test('shows full object name, lists lost and kept, omits empty sections, and places children before buttons', () => {
  const extraChoice: ReactNode = {
    type: 'checkbox',
    props: { label: 'Also delete local branch' }
  } as unknown as ReactNode
  const view = renderDialog({
    objectName: 'A very long conversation title that must not be cut short',
    lost: ['Conversation history'],
    kept: ['Committed code'],
    cancelLabel: 'Keep Conversation',
    children: extraChoice
  })

  expect(view.texts).toContain('A very long conversation title that must not be cut short')
  expect(view.texts).toContain('You lose')
  expect(view.texts).toContain('Stays')
  expect(view.listItems).toEqual(['Conversation history', 'Committed code'])
  expect(view.cancelButton.props.children).toBe('Keep Conversation')
  expect(view.confirmButton.props.children).toBe('Delete Conversation')

  const listIndex = view.elements.findIndex(({ type }) => type === 'li')
  const childIndex = view.elements.findIndex(({ type }) => type === 'checkbox')
  const firstButtonIndex = view.elements.findIndex(({ type }) => type === 'button')
  expect(childIndex).toBeGreaterThan(listIndex)
  expect(childIndex).toBeLessThan(firstButtonIndex)

  unmount()
  const lostOnly = renderDialog({ lost: ['Draft'], kept: [] })
  expect(lostOnly.texts).toContain('You lose')
  expect(lostOnly.texts).not.toContain('Stays')

  unmount()
  const keptOnly = renderDialog({ lost: [], kept: ['Repository'] })
  expect(keptOnly.texts).not.toContain('You lose')
  expect(keptOnly.texts).toContain('Stays')
})

test('first focus goes to the safe button so pressing Enter at once cancels, and focus returns to opener', () => {
  const opener = createControl('Delete button', true)
  Object.assign(globalThis.document, { activeElement: opener })
  const onConfirm = jest.fn(async () => null)
  const onClose = jest.fn()

  const view = renderDialog({ onConfirm, onClose, destructive: true })

  expect(view.cancelButton.props['data-autofocus']).toBe(true)
  expect(view.confirmButton.props['data-autofocus']).toBeUndefined()
  expect(activeControl?.label).toBe('Cancel')

  view.pressEnter()
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(onConfirm).not.toHaveBeenCalled()

  unmount()
  expect(opener.focus).toHaveBeenCalledWith({ preventScroll: true })
})

test('does not focus a removed opener after closing', () => {
  const opener = createControl('Deleted row button', true)
  Object.assign(globalThis.document, { activeElement: opener })

  renderDialog()
  opener.isConnected = false
  unmount()

  expect(opener.focus).not.toHaveBeenCalled()
})

test('Escape, close button, and click outside cancel when idle', () => {
  const onClose = jest.fn()
  const view = renderDialog({ onClose })

  expect(view.modal.props.closeOnEscape).toBe(true)
  expect(view.modal.props.closeOnClickOutside).toBe(true)
  expect(view.modal.props.withCloseButton).toBe(true)

  view.pressEscape()
  view.clickOutside()
  expect(onClose).toHaveBeenCalledTimes(2)
})

test('failed confirm keeps dialog open with alert error, and retrying succeeds and closes', async () => {
  const onConfirm = jest
    .fn<Promise<string | null>, []>()
    .mockResolvedValueOnce('The folder is in use.')
    .mockRejectedValueOnce(new Error('internal failure'))
    .mockResolvedValueOnce(null)
  const onClose = jest.fn()
  const props: Partial<ConsequenceDialogProps> = { onConfirm, onClose }

  let view = renderDialog(props)
  view.pressConfirm()
  await settle()

  view = renderDialog(props)
  expect(onClose).not.toHaveBeenCalled()
  expect(view.alertTexts).toEqual(['The folder is in use.'])
  expect(view.cancelButton.props.disabled).toBe(false)
  expect(view.confirmButton.props.disabled).toBe(false)
  expect(view.confirmButton.props.loading).toBe(false)

  view.pressConfirm()
  await settle()

  view = renderDialog(props)
  expect(onClose).not.toHaveBeenCalled()
  expect(view.alertTexts).toEqual(['The action could not be completed.'])

  view.pressConfirm()
  await settle()

  expect(onConfirm).toHaveBeenCalledTimes(3)
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('double click runs action once and Escape or click outside are ignored while working', async () => {
  let finish: (result: string | null) => void = () => {}
  const onConfirm = jest.fn(() => new Promise<string | null>((resolve) => (finish = resolve)))
  const onClose = jest.fn()
  const props: Partial<ConsequenceDialogProps> = { onConfirm, onClose }

  let view = renderDialog(props)
  // Two clicks before the disabled render is committed.
  ;(view.confirmButton.props.onClick as () => void)()
  ;(view.confirmButton.props.onClick as () => void)()
  // Escape/close arriving before re-render is also ignored.
  ;(view.modal.props.onClose as () => void)()

  expect(onConfirm).toHaveBeenCalledTimes(1)
  expect(onClose).not.toHaveBeenCalled()

  // Re-render while working: controls are locked.
  view = renderDialog(props)
  expect(view.cancelButton.props.disabled).toBe(true)
  expect(view.confirmButton.props.disabled).toBe(true)
  expect(view.confirmButton.props.loading).toBe(true)
  expect(view.modal.props.closeOnEscape).toBe(false)
  expect(view.modal.props.closeOnClickOutside).toBe(false)
  expect(view.modal.props.withCloseButton).toBe(false)

  view.pressEscape()
  view.clickOutside()
  ;(view.modal.props.onClose as () => void)()
  ;(view.cancelButton.props.onClick as () => void)()
  ;(view.confirmButton.props.onClick as () => void)()

  expect(onConfirm).toHaveBeenCalledTimes(1)
  expect(onClose).not.toHaveBeenCalled()

  finish(null)
  await settle()
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('ConfirmationModal keeps its frame styling and confirm/cancel behavior', () => {
  const onConfirm = jest.fn()
  const onCancel = jest.fn()
  const tree = collectElements(
    ConfirmationModal({
      title: 'Switch branch',
      text: 'Switch to unowned branch feature?',
      confirmLabel: 'Switch and send',
      destructive: false,
      onConfirm,
      onCancel
    })
  )

  const modal = tree.find(({ type }) => type === 'modal')!
  expect(modal.props.opened).toBe(true)
  expect(modal.props.centered).toBe(true)
  expect(modal.props.title).toBe('Switch branch')
  expect(modal.props.closeOnEscape).toBe(true)
  expect(modal.props.closeOnClickOutside).toBe(true)
  expect(modal.props.withCloseButton).toBe(true)
  expect(modal.props.styles).toEqual({
    content: { backgroundColor: 'var(--color-background)' },
    header: { backgroundColor: 'var(--color-background)', color: 'var(--color-foreground)' },
    close: { color: 'var(--color-foreground)' }
  })

  const buttons = tree.filter(({ type }) => type === 'button')
  ;(buttons[0].props.onClick as () => void)()
  ;(buttons[1].props.onClick as () => void)()
  ;(modal.props.onClose as () => void)()

  expect(onConfirm).toHaveBeenCalledTimes(1)
  expect(onCancel).toHaveBeenCalledTimes(2)
})
