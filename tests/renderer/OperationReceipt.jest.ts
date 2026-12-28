jest.mock('react', () => ({ useState: (initial: unknown) => [initial, jest.fn()] }))
jest.mock('react/jsx-runtime', () => ({
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props })
}))
jest.mock('@mantine/core', () => ({
  Anchor: 'a',
  Button: 'button',
  Group: 'group',
  Stack: 'stack',
  Text: 'text'
}))
jest.mock('@phosphor-icons/react', () => ({
  CheckCircleIcon: 'icon',
  FloppyDiskIcon: 'icon',
  PaperPlaneTiltIcon: 'icon',
  QuestionIcon: 'icon',
  XCircleIcon: 'icon'
}))

import { OperationReceipt } from '../../src/renderer/src/components/operations/OperationReceipt'
import type { OperationReceipt as Receipt } from '../../src/shared/operationReceipt'

interface TestElement {
  type: unknown
  props: Record<string, unknown> & { children?: unknown }
}

function elements(value: unknown): TestElement[] {
  if (Array.isArray(value)) return value.flatMap(elements)
  if (!value || typeof value !== 'object' || !('type' in value)) return []
  const element = value as TestElement
  if (typeof element.type === 'function') return elements(element.type(element.props))
  return [element, ...elements(element.props.children)]
}

function render(overrides: Partial<Receipt>): {
  state: unknown
  icons: number
  buttons: TestElement[]
  links: unknown[]
  onCheck: jest.Mock
  onRetry: jest.Mock
} {
  const onCheck = jest.fn().mockResolvedValue(undefined)
  const onRetry = jest.fn().mockResolvedValue(undefined)
  const receipt: Receipt = {
    id: crypto.randomUUID(),
    kind: 'createTask',
    effect: 'create',
    projectId: crypto.randomUUID(),
    workItemId: null,
    destination: 'Backend list',
    state: 'saved',
    savedAt: '2026-12-28T12:00:00.000Z',
    requestedAt: null,
    confirmedAt: null,
    error: null,
    remote: null,
    ...overrides
  }
  const tree = elements(OperationReceipt({ receipt, onCheck, onRetry }))
  return {
    state: tree.find(({ props }) => props.role === 'status')!.props.children,
    icons: tree.filter(({ type }) => type === 'icon').length,
    buttons: tree.filter(({ type }) => type === 'button'),
    links: tree.filter(({ type }) => type === 'a').map(({ props }) => props.href),
    onCheck,
    onRetry
  }
}

describe('OperationReceipt', () => {
  test.each([
    ['saved', 'Saved on this computer', ['Try again']],
    ['requested', 'Sending', []],
    ['confirmed', 'Confirmed', []],
    ['failed', 'Failed', ['Try again']],
    ['unknown', 'Outcome unknown', ['Check']]
  ] as const)('shows %s as "%s"', (state, label, actions) => {
    const view = render({ state })
    expect(view.state).toBe(label)
    expect(view.icons).toBe(1)
    expect(view.buttons.map(({ props }) => props.children)).toEqual(actions)
  })

  test('calls the matching handler', () => {
    const unknown = render({ state: 'unknown' })
    ;(unknown.buttons[0].props.onClick as () => void)()
    expect(unknown.onCheck).toHaveBeenCalledTimes(1)
    const failed = render({ state: 'failed' })
    ;(failed.buttons[0].props.onClick as () => void)()
    expect(failed.onRetry).toHaveBeenCalledTimes(1)
  })

  test('links to a confirmed object', () => {
    const url = 'https://app.clickup.com/t/1'
    expect(render({ state: 'confirmed', remote: { label: 'Task', url } }).links).toEqual([url])
  })
})
