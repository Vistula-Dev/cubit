import assert from 'node:assert/strict'
import test from 'node:test'
import {
  splitSide,
  workbenchRegions
} from '../../src/renderer/src/components/workbench/tabLayout.ts'
import { emptyWorkbench, openTab, moveTab } from '../../src/renderer/src/models/workbenchTabs.ts'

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
      openTab(emptyWorkbench, { kind: 'project', entityId: 'p' }, 'p', { permanent: true }),
      { kind: 'workItem', entityId: 'w' },
      'w',
      { permanent: true }
    ),
    { kind: 'inbox' },
    'i',
    { permanent: true }
  )
  session = moveTab(session, 'w', { groupId: 'main', side: 'right' }, 'right')
  session = moveTab(session, 'i', { groupId: 'main', side: 'bottom' }, 'bottom')
  if (session.layout.kind !== 'split') throw new Error('Expected split')
  session.layout.ratio = 0.4
  const groups = workbenchRegions(session.layout).filter(({ node }) => node.kind === 'group')
  assert.deepEqual(
    groups.map(({ bounds }) => bounds),
    [
      { left: 0, top: 0, width: 40, height: 50 },
      { left: 0, top: 50, width: 40, height: 50 },
      { left: 40, top: 0, width: 60, height: 100 }
    ]
  )
})
