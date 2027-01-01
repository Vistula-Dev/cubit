import assert from 'node:assert/strict'
import test from 'node:test'
import { referencedAttachments } from '../../src/renderer/src/components/workbench/workbenchStorage.ts'
import { emptyWorkbench, openTab } from '../../src/renderer/src/models/workbenchTabs.ts'

test('attachments of open, inner and closed tabs in every session count as referenced', () => {
  const session = openTab(emptyWorkbench, { kind: 'ideas', entityId: 'all' }, 'tab', {
    permanent: true
  })
  const [tab] = session.tabs
  const withFiles = (...ids: string[]): Record<string, unknown> => ({
    'message-attachments': ids.map((id) => ({ id }))
  })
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

test('files of shared drafts stay referenced even when no tab holds them', () => {
  assert.deepEqual(
    referencedAttachments(
      [emptyWorkbench],
      [
        {
          key: 'message:draft-1',
          kind: 'message',
          title: 'Draft message',
          attachmentIds: ['draft-att-1', 'draft-att-2'],
          baseRevision: null,
          updatedAt: '2026-06-01T10:00:00.000Z'
        }
      ]
    ),
    new Set(['draft-att-1', 'draft-att-2'])
  )
})
