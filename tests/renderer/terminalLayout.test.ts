import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addPane,
  cycleFrom,
  focusPane,
  removePane,
  type TerminalLayout,
  type TerminalPane
} from '../../src/renderer/src/models/terminalLayout.ts'

const pane = (id: string): TerminalPane => ({
  id,
  scope: { projectId: 'project', workItemId: null }
})
const empty: TerminalLayout<TerminalPane> = { groups: [], selected: {} }

test('a new terminal opens a selected group and a split joins the group it came from', () => {
  const first = addPane(empty, pane('a'))
  const group = first.selected.project
  const split = addPane(addPane(first, pane('b')), pane('c'), group)
  assert.deepEqual(
    split.groups.map(({ panes, activeId }) => [panes.map(({ id }) => id), activeId]),
    [
      [['a', 'c'], 'c'],
      [['b'], 'b']
    ]
  )
  assert.equal(split.selected.project, group)
})

test('closing a pane moves the focus on, and closing the last one removes the group', () => {
  const group = addPane(empty, pane('a'))
  const split = addPane(group, pane('b'), group.selected.project)
  assert.equal(removePane(split, 'b').groups[0].activeId, 'a')
  assert.equal(removePane(focusPane(split, 'a'), 'b').groups[0].activeId, 'a')
  assert.deepEqual(removePane(group, 'a').groups, [])
})

test('cycling goes round at both ends', () => {
  const panes = [pane('a'), pane('b'), pane('c')]
  assert.equal(cycleFrom(panes, 'a', -1)?.id, 'c')
  assert.equal(cycleFrom(panes, 'c', 1)?.id, 'a')
  assert.equal(cycleFrom([], undefined, 1), undefined)
})
