import assert from 'node:assert/strict'
import test from 'node:test'
import type { Draft, DraftsAPI } from '../../src/shared/drafts.ts'
import { KeptViews, showKeptView } from '../../src/renderer/src/components/workbench/KeptViews.ts'
import {
  closeWorkbenchTabs,
  reopenTab
} from '../../src/renderer/src/components/workbench/workbenchActions.ts'
import {
  emptyWorkbench,
  openTab,
  type WorkbenchTab
} from '../../src/renderer/src/models/workbenchTabs.ts'

/** Stands in for the main process, which every window shares. */
class FakeDrafts {
  readonly saved = new Map<string, Draft>()
  failKey = ''
  private readonly listeners = new Set<Parameters<DraftsAPI['onChanged']>[0]>()

  readonly api: DraftsAPI = {
    request: (async (request: Parameters<DraftsAPI['request']>[0]) => {
      if (request.action === 'list') return { ok: true, drafts: [...this.saved.values()] }
      if (request.action === 'read') return { ok: true, draft: this.saved.get(request.key) ?? null }
      if (request.action === 'save') {
        if (this.failKey && request.draft.key.includes(this.failKey))
          return { ok: false, error: 'The disk is full.' }
        this.saved.set(request.draft.key, request.draft)
      } else this.saved.delete(request.key)
      for (const listener of this.listeners) listener({ drafts: [...this.saved.values()] })
      return { ok: true }
    }) as DraftsAPI['request'],
    onChanged: (listener) => {
      this.listeners.add(listener)
      return () => this.listeners.delete(listener)
    }
  }
}

/** Keeps views that nobody edits meanwhile. */
const keep = (
  views: KeptViews,
  tabs: { tab: WorkbenchTab; title: string }[]
): Promise<string | null> => views.keep(() => tabs)

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

const content = { kind: 'conversation', entityId: null, projectId: 'p' } as const

function tab(id: string, values: WorkbenchTab['values']): WorkbenchTab {
  return { id, groupId: 'main', content, temporary: true, values }
}

test('a view kept in one window opens with its drafts in another, once', async () => {
  const drafts = new FakeDrafts()
  const floating = new KeptViews(drafts.api)
  floating.connect()
  const main = new KeptViews(drafts.api)
  main.connect()
  const values = { 'message-html': '<p>Hello</p>', 'message-attachments': ['file'] }
  assert.equal(await keep(floating, [{ tab: tab('a', values), title: 'Hello' }]), null)
  assert.deepEqual([...drafts.saved.values()][0].attachmentIds, ['file'])

  await settle()
  const kept = main.find(content)
  assert.ok(kept)
  assert.equal(main.find({ ...content, projectId: 'other' }), undefined)
  const opened = showKeptView(openTab(emptyWorkbench, content, 'new'), 'new', kept.view)
  assert.deepEqual(opened.tabs[0].values, values)
  assert.equal(opened.tabs[0].temporary, false)
  await main.remove(kept.key)
  assert.equal(main.find(content), undefined)
  assert.equal(floating.find(content), undefined)
})

test('views of one record keep separate drafts, and reopening finds its own', async () => {
  const drafts = new FakeDrafts()
  const views = new KeptViews(drafts.api)
  views.connect()
  await keep(views, [
    { tab: tab('a', { text: 'first' }), title: '' },
    { tab: tab('b', { text: 'second' }), title: '' }
  ])
  assert.equal(drafts.saved.size, 2)
  assert.deepEqual(views.find(content, 'a')?.view.values, { text: 'first' })
})

test('text typed while a view is being stored is stored too', async () => {
  const drafts = new FakeDrafts()
  let latest = tab('a', { text: 'Hel' })
  const keeping = new KeptViews(drafts.api).keep(() => [{ tab: latest, title: '' }])
  latest = tab('a', { text: 'Hello' })
  assert.equal(await keeping, null)
  assert.deepEqual([...drafts.saved.values()][0].value, { values: { text: 'Hello' } })
})

test('a view whose message was sent while it was being stored leaves no draft', async () => {
  const drafts = new FakeDrafts()
  let latest = [{ tab: tab('a', { text: 'Hello' }), title: '' }]
  const keeping = new KeptViews(drafts.api).keep(() => latest)
  latest = []
  assert.equal(await keeping, null)
  assert.equal(drafts.saved.size, 0)
})

test('a closed new Conversation reopens without the draft of another one', async () => {
  const views = new KeptViews(new FakeDrafts().api)
  await keep(views, [{ tab: tab('a', { text: 'first' }), title: '' }])
  assert.equal(views.find(content, 'b'), undefined)
  assert.ok(views.find(content, 'a'))
  // Opening a new Conversation from the Project continues the draft.
  assert.ok(views.find(content))
})

test('the draft of a Conversation names it, so that the sidebar can mark it', async () => {
  const drafts = new FakeDrafts()
  const entityId = crypto.randomUUID()
  await keep(new KeptViews(drafts.api), [
    { tab: { ...tab('a', {}), content: { ...content, entityId } }, title: '' }
  ])
  assert.equal([...drafts.saved.values()][0].conversationId, entityId)
})

test('a view that cannot be stored keeps none of them', async () => {
  const drafts = new FakeDrafts()
  const views = new KeptViews(drafts.api)
  drafts.failKey = '|b'
  assert.equal(
    await keep(views, [
      { tab: tab('a', {}), title: '' },
      { tab: tab('b', {}), title: '' }
    ]),
    'The disk is full.'
  )
  assert.equal(drafts.saved.size, 0)
  const large = { text: 'x'.repeat(2 * 1024 * 1024) }
  assert.match((await keep(views, [{ tab: tab('c', large), title: '' }])) ?? '', /too large/)
})

test('a closed tab whose view was stored does not bring back its old draft', () => {
  const session = openTab(emptyWorkbench, content, 'a')
  session.tabs[0].values = { text: 'draft' }
  const closed = closeWorkbenchTabs(session, ['a'], {
    open: new Set(),
    kept: new Set(['a'])
  })
  assert.deepEqual(reopenTab(closed).tabs[0].values, {})
})
