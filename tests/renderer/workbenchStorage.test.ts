import assert from 'node:assert/strict'
import test from 'node:test'
import { referencedAttachments } from '../../src/renderer/src/components/workbench/workbenchStorage.ts'
import { emptyWorkbench, openTab } from '../../src/renderer/src/models/workbenchTabs.ts'

test('attachments of open, inner and closed tabs in every session count as referenced', () => {
  const session = openTab(emptyWorkbench, { kind: 'ideas', entityId: 'all' }, 'tab', {
    permanent: true
  })
  const [tab] = session.tabs
  const withFiles = (...ids: string[]): Record<string, unknown> => ({ 'message-attachments': ids })
  assert.deepEqual(
    referencedAttachments([
      {
        ...session,
        tabs: [
          {
            ...tab,
            values: withFiles('open', 'second'),
            innerView: { direction: 'horizontal', values: withFiles('inner') }
          }
        ],
        closedTabs: [{ ...tab, values: withFiles('closed') }]
      },
      { ...session, tabs: [tab, { ...tab, values: withFiles('floating') }] }
    ]),
    new Set(['open', 'second', 'inner', 'closed', 'floating'])
  )
})
