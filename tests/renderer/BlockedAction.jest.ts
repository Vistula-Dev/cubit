jest.mock('react', () => ({ useId: () => 'reason-id' }))
jest.mock('react/jsx-runtime', () => ({
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props })
}))
jest.mock('@mantine/core', () => ({ Anchor: 'anchor', Text: 'text' }))

import { BlockedAction, type BlockedReason } from '../../src/renderer/src/components/BlockedAction'
import { blockedButtonProps } from '../../src/renderer/src/components/blockedButtonProps'

interface TestElement {
  type: unknown
  props: Record<string, unknown> & { children?: unknown }
}

function elements(value: unknown): TestElement[] {
  if (Array.isArray(value)) return value.flatMap(elements)
  if (!value || typeof value !== 'object' || !('type' in value)) return []
  const element = value as TestElement
  return [element, ...elements(element.props.children)]
}

function render(reason: BlockedReason | null): {
  root: TestElement
  button: TestElement
  status: TestElement
  links: TestElement[]
  onAction: jest.Mock
} {
  const onAction = jest.fn()
  const tree = elements(
    BlockedAction({
      reason,
      children: ({ blocked, describedBy }) =>
        ({
          type: 'button',
          props: blockedButtonProps(blocked, describedBy, onAction)
        }) as unknown as React.ReactNode
    })
  )
  return {
    root: tree[0],
    button: tree.find(({ type }) => type === 'button')!,
    status: tree.find(({ props }) => props.role === 'status')!,
    links: tree.filter(({ type }) => type === 'anchor'),
    onAction
  }
}

function click(button: TestElement): jest.Mock {
  const preventDefault = jest.fn()
  ;(button.props.onClick as (event: unknown) => void)({ preventDefault })
  return preventDefault
}

describe('BlockedAction', () => {
  test('shows the reason and describes the button with it', () => {
    const { button, status, links } = render({ text: 'Stop the agent first.' })
    expect(status.props.children).toBe('Stop the agent first.')
    expect(status.props.className).not.toContain('sr-only')
    expect(button.props['aria-describedby']).toBe(status.props.id)
    expect(links).toEqual([])
  })

  test('opens the place that solves the problem from a real button', () => {
    const onOpen = jest.fn()
    const { links, status } = render({
      text: 'Stop the agent first.',
      link: { label: 'Go to Run', onOpen }
    })
    expect(links).toHaveLength(1)
    expect(links[0].props).toMatchObject({
      component: 'button',
      type: 'button',
      children: 'Go to Run'
    })
    // The announcement contains only the reason.
    expect(elements(status.props.children)).toEqual([])
    ;(links[0].props.onClick as () => void)()
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  test('keeps a blocked button focusable, but its click does nothing', () => {
    const { button, onAction } = render({ text: 'Stop the agent first.' })
    expect(button.props['aria-disabled']).toBe(true)
    expect(button.props).not.toHaveProperty('disabled')
    // Prevented, so that a submit button does not submit its form either.
    expect(click(button)).toHaveBeenCalledTimes(1)
    expect(onAction).not.toHaveBeenCalled()
  })

  test('without a reason, leaves the button and the layout alone', () => {
    const { root, button, status, links, onAction } = render(null)
    expect(root.props.className).toBe('contents')
    expect(status.props.className).toContain('sr-only')
    expect(status.props.children).toBeUndefined()
    expect(links).toEqual([])
    expect(button.props['aria-disabled']).toBeUndefined()
    expect(button.props['aria-describedby']).toBeUndefined()
    expect(click(button)).not.toHaveBeenCalled()
    expect(onAction).toHaveBeenCalledTimes(1)
  })
})
