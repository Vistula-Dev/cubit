import assert from 'node:assert/strict'
import test from 'node:test'
import {
  extractAttachments,
  putSession
} from '../../src/renderer/src/components/workbench/workbenchStorage.ts'
import {
  emptyWorkbench,
  openTab,
  restoreWorkbench
} from '../../src/renderer/src/models/workbenchTabs.ts'

const attachment = { name: 'test.txt', mimeType: 'text/plain', data: 'YWJj' }

test('legacy attachments migrate from active, inner and closed tabs without altering input', () => {
  const original = openTab(emptyWorkbench, { kind: 'ideas', entityId: 'all' }, 'tab', {
    permanent: true
  })
  const tab = {
    ...original.tabs[0],
    values: { 'message-attachments': [attachment, 'existing'] },
    innerView: { direction: 'horizontal' as const, values: { 'message-attachments': [attachment] } }
  }
  const session = { ...original, tabs: [tab], closedTabs: [{ ...tab, id: 'closed' }] }
  let id = 0
  const result = extractAttachments(session, () => `id-${++id}`)
  assert.deepEqual(result.session.tabs[0].values['message-attachments'], ['id-1', 'existing'])
  assert.deepEqual(result.session.tabs[0].innerView?.values['message-attachments'], ['id-2'])
  assert.deepEqual(result.session.closedTabs?.[0].values['message-attachments'], [
    'id-3',
    'existing'
  ])
  assert.deepEqual(
    result.attachments.map(({ attachment: value }) => value),
    [attachment, attachment, attachment, attachment]
  )
  assert.deepEqual(session.tabs[0].values['message-attachments'], [attachment, 'existing'])
  assert.deepEqual(restoreWorkbench(result.session).tabs[0].values['message-attachments'], [
    'id-1',
    'existing'
  ])
})

test('session and extracted attachment writes share the supplied transaction', () => {
  const calls: { store: string; key: IDBValidKey; value: unknown }[] = []
  const transaction = {
    objectStore: (store: string) => ({
      put: (value: unknown, key: IDBValidKey) => calls.push({ store, key, value })
    })
  } as unknown as IDBTransaction
  const initial = openTab(emptyWorkbench, { kind: 'ideas', entityId: 'all' }, 'tab', {
    permanent: true
  })
  const session = {
    ...initial,
    tabs: initial.tabs.map((tab) => ({ ...tab, values: { 'message-attachments': [attachment] } }))
  }
  const result = putSession(transaction, 'current', session)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].store, 'attachments')
  assert.deepEqual(calls[0].value, attachment)
  assert.equal(calls[1].store, 'session')
  assert.equal(calls[1].value, result)
  assert.deepEqual(result.tabs[0].values['message-attachments'], [calls[0].key])
})
