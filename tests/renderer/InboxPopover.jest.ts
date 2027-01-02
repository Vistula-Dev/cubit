import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AttentionEntry } from '../../src/shared/attention'
import type { Project } from '../../src/shared/projects'
import type { WorkItem } from '../../src/renderer/src/models/WorkItem'

jest.mock('@mantine/core', () => ({
  Button: ({ children, ...props }: { children?: ReactNode }) =>
    createElement('button', props, children),
  Group: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
  Stack: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
  Text: ({ children, role }: { children?: ReactNode; role?: string }) =>
    createElement('span', role ? { role } : null, children),
  UnstyledButton: ({ children, ...props }: { children?: ReactNode }) =>
    createElement('button', props, children)
}))
jest.mock('@phosphor-icons/react', () => ({
  CircleIcon: () => createElement('span'),
  ClockIcon: () => createElement('span'),
  ShieldWarningIcon: () => createElement('span'),
  WarningCircleIcon: () => createElement('span')
}))

import { InboxPopover } from '../../src/renderer/src/components/inbox/InboxPopover'
import {
  ideaStore,
  projectStore,
  workItemStore
} from '../../src/renderer/src/components/workbench/entityStores'

const projectId = '00000000-0000-4000-8000-000000000010'
const workItemId = '00000000-0000-4000-8000-000000000020'

function makeEntry(index: number, overrides: Partial<AttentionEntry> = {}): AttentionEntry {
  return {
    id: `permission:${index}`,
    kind: 'permission',
    group: 'needsAttention',
    title: `Conversation ${index}`,
    reason: `Run check ${index}`,
    note: null,
    actionLabel: 'Open Conversation',
    projectId,
    since: new Date().toISOString(),
    source: { workItemId },
    ...overrides
  }
}

beforeEach(() => {
  projectStore.replace([{ id: projectId, name: 'Alpha' } as Project])
  workItemStore.replace([{ id: workItemId, name: 'Fix login redirect' } as WorkItem])
  ideaStore.replace([])
})

test('shows the empty message when no entries exist and the list was read', () => {
  const html = renderToStaticMarkup(
    createElement(InboxPopover, {
      entries: [],
      incomplete: false,
      opened: true,
      onOpenEntry: () => {},
      onOpenInbox: () => {}
    })
  )
  expect(html).toContain('Nothing needs you right now')
  expect(html).not.toContain('Could not read Inbox entries.')
  expect(html).toContain('Open Inbox')
})

test('says the list could not be read when empty and incomplete', () => {
  const html = renderToStaticMarkup(
    createElement(InboxPopover, {
      entries: [],
      incomplete: true,
      opened: true,
      onOpenEntry: () => {},
      onOpenInbox: () => {}
    })
  )
  expect(html).toContain('Could not read Inbox entries.')
  expect(html).not.toContain('Nothing needs you right now')
})

test('shows at most five entries, project and work item names, overflow count and partial warning', () => {
  const entries = Array.from({ length: 7 }, (_, index) => makeEntry(index + 1))
  const html = renderToStaticMarkup(
    createElement(InboxPopover, {
      entries,
      incomplete: true,
      opened: true,
      onOpenEntry: () => {},
      onOpenInbox: () => {}
    })
  )
  expect(html).toContain('7 open')
  expect(html).toContain('Some Inbox entries could not be read.')
  expect(html).toContain('Alpha')
  expect(html).toContain('Fix login redirect')
  expect(html).toContain('Run check 1')
  expect(html).toContain('Run check 5')
  expect(html).not.toContain('Run check 6')
  expect(html).toContain('2 more in Inbox')
})

test('shows the note of an entry next to its reason', () => {
  const html = renderToStaticMarkup(
    createElement(InboxPopover, {
      entries: [makeEntry(1, { note: 'Retry is running' })],
      incomplete: false,
      opened: true,
      onOpenEntry: () => {},
      onOpenInbox: () => {}
    })
  )
  expect(html).toContain('Run check 1')
  expect(html).toContain('Retry is running')
})
