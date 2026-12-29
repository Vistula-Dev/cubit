jest.mock('react/jsx-runtime', () => ({
  Fragment: 'fragment',
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props })
}))
jest.mock('@mantine/core', () => ({
  Anchor: 'a',
  Group: 'div',
  Stack: 'div',
  Text: 'span',
  Tooltip: 'tooltip'
}))
jest.mock('@phosphor-icons/react', () => ({
  ArrowSquareOutIcon: 'icon',
  CaretDownIcon: 'icon',
  CheckCircleIcon: 'icon',
  ClockIcon: 'icon',
  UsersIcon: 'icon',
  WarningCircleIcon: 'icon',
  XCircleIcon: 'icon'
}))

import type { GitHubPullRequestRequirements } from '../../src/shared/integrations/github/contracts'
import { PullRequestRequirementList } from '../../src/renderer/src/integrations/github/PullRequestRequirementList'

interface TestNode {
  type: unknown
  props: Record<string, unknown> & { children?: unknown }
}

function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand)
  if (!node || typeof node !== 'object' || !('type' in node)) return node
  const element = node as TestNode
  if (typeof element.type === 'function')
    return expand((element.type as (props: Record<string, unknown>) => unknown)(element.props))
  return {
    type: element.type,
    props: { ...element.props, children: expand(element.props.children) }
  }
}

function walk(node: unknown): TestNode[] {
  if (Array.isArray(node)) return node.flatMap(walk)
  if (!node || typeof node !== 'object' || !('type' in node)) return []
  const element = node as TestNode
  return [element, ...walk(element.props.children)]
}

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (!node || typeof node !== 'object' || !('props' in node)) return ''
  return textOf((node as TestNode).props.children)
}

const prUrl = 'https://github.com/octocat/repo/pull/42'

function render(requirements: GitHubPullRequestRequirements | undefined): TestNode | null {
  const rendered = expand(PullRequestRequirementList({ requirements, pullRequestUrl: prUrl }))
  return rendered ? (rendered as TestNode) : null
}

test('unknown requirements render nothing and available empty requirements show the satisfied placeholder', () => {
  expect(render(undefined)).toBeNull()
  const tree = render({
    status: 'available',
    required: [],
    optional: [],
    approvals: { missing: 0, changesRequested: false },
    conflicts: false,
    checksUrl: null
  })
  expect(textOf(tree)).toContain('All GitHub requirements satisfied')
  expect(walk(tree).filter(({ type }) => type === 'details')).toHaveLength(0)
})

test('passing checks remain visible with an All passed summary and a full passing bar', () => {
  const tree = render({
    status: 'available',
    required: [{ name: 'build', result: 'passed', url: `${prUrl}/checks` }],
    optional: [{ name: 'lint', result: 'passed', url: null }],
    approvals: { missing: 0, changesRequested: false },
    conflicts: false,
    checksUrl: `${prUrl}/checks`
  })
  const groups = walk(tree).filter(({ props }) => props.role === 'group')
  expect(groups).toHaveLength(2)
  expect(textOf(tree)).toContain('All GitHub requirements satisfied')
  for (const group of groups) {
    expect(textOf(group)).toContain('All passed')
    const bar = walk(group).find(
      ({ props }) => props['aria-label'] === '1 passed, 0 running, 0 failed'
    )
    expect(
      walk(bar)
        .filter(({ props }) => props.style)
        .map(({ props }) => props.style)
    ).toEqual([{ width: '100%' }])
  }
  expect(
    walk(tree)
      .filter(({ type }) => type === 'tooltip')
      .map(({ props }) => props.label)
  ).toEqual(['Passed', 'Passed'])
})

test('one required running check and one optional failed check render in separate groups', () => {
  const tree = render({
    status: 'available',
    required: [
      { name: 'ci/build', result: 'running', url: 'https://github.com/octocat/repo/runs/1' }
    ],
    optional: [
      { name: 'ci/lint', result: 'failed', url: 'https://github.com/octocat/repo/runs/2' }
    ],
    approvals: { missing: 0, changesRequested: false },
    conflicts: false,
    checksUrl: `${prUrl}/checks`
  })
  const groups = walk(tree).filter(({ props }) => props.role === 'group')
  expect(groups.map(({ props }) => props['aria-label'])).toEqual([
    'Required checks',
    'Optional checks'
  ])
  expect(textOf(groups[0])).toContain('ci/build')
  expect(textOf(tree)).not.toContain('All GitHub requirements satisfied')
  expect(textOf(groups[0])).toContain('running')
  expect(textOf(groups[0])).not.toContain('ci/lint')
  expect(textOf(groups[1])).toContain('1 failed')
  expect(textOf(groups[1])).toContain('ci/lint')
  expect(textOf(groups[1])).toContain('failed')
  expect(textOf(groups[1])).not.toContain('ci/build')
  const links = walk(tree).filter(({ type }) => type === 'a')
  expect(links.map(({ props }) => props.href)).toEqual([
    'https://github.com/octocat/repo/runs/1',
    'https://github.com/octocat/repo/runs/2',
    `${prUrl}/checks`
  ])
  expect(textOf(links.at(-1))).toBe('View all checks')
  expect(
    walk(tree)
      .filter(({ type }) => type === 'tooltip')
      .map(({ props }) => props.label)
  ).toEqual(['Running', 'Failed'])
  expect(
    walk(tree)
      .filter(({ type }) => type === 'li')
      .map(textOf)
  ).toEqual(['ci/build', 'ci/lint'])
})

test('two non-passing optional checks show plural count with link and no required group', () => {
  const tree = render({
    status: 'available',
    required: [],
    optional: [
      { name: 'e2e', result: 'failed', url: 'https://github.com/octocat/repo/runs/10' },
      { name: 'perf', result: 'running', url: null }
    ],
    approvals: { missing: 0, changesRequested: false },
    conflicts: false,
    checksUrl: `${prUrl}/checks`
  })
  const groups = walk(tree).filter(({ props }) => props.role === 'group')
  expect(groups.map(({ props }) => props['aria-label'])).toEqual(['Optional checks'])
  expect(textOf(groups[0])).toContain('1 running, 1 failed')
  expect(textOf(groups[0])).toContain('e2e')
  expect(textOf(groups[0])).toContain('perf')
})

test('missing approvals, changes requested, and conflicts appear in the required group without check messages', () => {
  const tree = render({
    status: 'available',
    required: [],
    optional: [],
    approvals: { missing: 2, changesRequested: true },
    conflicts: true,
    checksUrl: null
  })
  const groups = walk(tree).filter(({ type, props }) => type === 'ul' && props['aria-label'])
  expect(groups.map(({ props }) => props['aria-label'])).toEqual(['Required by GitHub'])
  const text = textOf(groups[0])
  expect(text).toContain('Merge conflicts must be resolved')
  expect(text).toContain('Changes requested by reviewer')
  expect(text).toContain('2 approvals missing')
  expect(text).not.toContain('check')
  expect(textOf(tree)).not.toContain('All GitHub requirements satisfied')
})

test('mixed check summaries and bar proportions include passed checks without hiding pending results', () => {
  const tree = render({
    status: 'available',
    required: [
      { name: 'types', result: 'passed', url: null },
      { name: 'format', result: 'passed', url: null },
      { name: 'build', result: 'running', url: null },
      { name: 'test', result: 'failed', url: null }
    ],
    optional: [],
    approvals: { missing: 0, changesRequested: false },
    conflicts: false,
    checksUrl: null
  })
  const summary = walk(tree).find(({ type }) => type === 'summary')
  expect(textOf(summary)).toContain('1 running, 1 failed')
  expect(
    walk(summary)
      .filter(({ props }) => props.style)
      .map(({ props }) => props.style)
  ).toEqual([{ width: '50%' }, { width: '25%' }, { width: '25%' }])
  expect(
    walk(tree)
      .filter(({ type }) => type === 'li')
      .map(textOf)
  ).toEqual(['types', 'format', 'build', 'test'])
  const link = walk(tree).find(({ type }) => type === 'a')
  expect(link?.props.href).toBe(prUrl)
})

test('unavailable rules show the message with View on GitHub and no empty list', () => {
  const tree = render({ status: 'unavailable' })
  const nodes = walk(tree)
  expect(textOf(tree)).toContain('GitHub has not said what is missing')
  expect(nodes.filter(({ type }) => type === 'ul')).toHaveLength(0)
  const link = nodes.find(({ type }) => type === 'a')
  expect(link?.props.href).toBe(prUrl)
  expect(textOf(link)).toContain('View on GitHub')
})
