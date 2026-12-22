import assert from 'node:assert/strict'
import test from 'node:test'
import {
  splitSide,
  workspaceRegions
} from '../../src/renderer/src/components/workspace/workspaceLayout.ts'
import { emptyWorkspace, openTab, moveTab } from '../../src/renderer/src/models/workspaceTabs.ts'

test('edge drops choose four split directions while the center moves into the group', () => {
  assert.equal(splitSide(0.5, 0.5), undefined)
  assert.equal(splitSide(0.05, 0.5), 'left')
  assert.equal(splitSide(0.95, 0.5), 'right')
  assert.equal(splitSide(0.5, 0.05), 'top')
  assert.equal(splitSide(0.5, 0.95), 'bottom')
})

test('nested split regions tile the central area and follow persisted proportions', () => {
  let session = openTab(
    openTab(
      openTab(emptyWorkspace, { kind: 'project', entityId: 'p' }, true, 'p'),
      { kind: 'workItem', entityId: 'w' },
      true,
      'w'
    ),
    { kind: 'inbox' },
    true,
    'i'
  )
  session = moveTab(session, 'w', 'main', undefined, 'right', 'right')
  session = moveTab(session, 'i', 'main', undefined, 'bottom', 'bottom')
  if (session.layout.kind !== 'split') throw new Error('Expected split')
  session.layout.ratio = 0.4
  const groups = workspaceRegions(session.layout).filter(({ node }) => node.kind === 'group')
  assert.deepEqual(
    groups.map(({ bounds }) => bounds),
    [
      { left: 0, top: 0, width: 40, height: 50 },
      { left: 0, top: 50, width: 40, height: 50 },
      { left: 40, top: 0, width: 60, height: 100 }
    ]
  )
})
