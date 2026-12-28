jest.mock('react/jsx-runtime', () => ({
  Fragment: 'fragment',
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props })
}))
jest.mock('@mantine/core', () => ({
  Anchor: 'a',
  Group: 'div',
  Stack: 'div',
  Text: 'span'
}))
jest.mock('@phosphor-icons/react', () => ({
  ArrowSquareOutIcon: 'icon',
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

test('a pull request without any checks or missing requirements renders nothing', () => {
  expect(render(undefined)).toBeNull()
  expect(
    render({
      status: 'available',
      required: [],
      optional: [],
      approvals: { missing: 0, changesRequested: false },
      conflicts: false,
      checksUrl: null
    })
  ).toBeNull()
  expect(
    render({
      status: 'available',
      required: [
        { name: 'build', result: 'passed', url: 'https://github.com/octocat/repo/runs/1' }
      ],
      optional: [{ name: 'lint', result: 'passed', url: 'https://github.com/octocat/repo/runs/2' }],
      approvals: { missing: 0, changesRequested: false },
      conflicts: false,
      checksUrl: `${prUrl}/checks`
    })
  ).toBeNull()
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
    'Required by GitHub',
    'Optional GitHub checks'
  ])
  expect(textOf(groups[0])).toContain('ci/build')
  expect(textOf(groups[0])).toContain('running')
  expect(textOf(groups[0])).not.toContain('ci/lint')
  expect(textOf(groups[1])).toContain('1 optional GitHub check has not passed')
  expect(textOf(groups[1])).toContain('ci/lint')
  expect(textOf(groups[1])).toContain('failed')
  expect(textOf(groups[1])).not.toContain('ci/build')
  const links = walk(groups[1]).filter(({ type }) => type === 'a')
  expect(links.map(({ props }) => props.href)).toEqual([
    `${prUrl}/checks`,
    'https://github.com/octocat/repo/runs/2'
  ])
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
  expect(groups.map(({ props }) => props['aria-label'])).toEqual(['Optional GitHub checks'])
  expect(textOf(groups[0])).toContain('2 optional GitHub checks have not passed')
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
  const groups = walk(tree).filter(({ props }) => props.role === 'group')
  expect(groups.map(({ props }) => props['aria-label'])).toEqual(['Required by GitHub'])
  const text = textOf(groups[0])
  expect(text).toContain('Merge conflicts must be resolved')
  expect(text).toContain('Changes requested by reviewer')
  expect(text).toContain('2 approvals missing')
  expect(text).not.toContain('check')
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
