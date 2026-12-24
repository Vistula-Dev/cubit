import assert from 'node:assert/strict'
import test from 'node:test'
import { SessionPersistence } from '../../src/renderer/src/components/workbench/SessionPersistence.ts'
import { WorkbenchSessionStore } from '../../src/renderer/src/components/workbench/WorkbenchSessionStore.ts'
import { emptyWorkbench, openTab } from '../../src/renderer/src/models/workbenchTabs.ts'

test('quiet changes debounce, structural changes save immediately, and flush and stop persist pending values', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = new WorkbenchSessionStore()
  store.restore(
    openTab(emptyWorkbench, { kind: 'ideas', entityId: 'all' }, 'tab', { permanent: true })
  )
  const writes: unknown[] = []
  const persistence = new SessionPersistence(store, () =>
    writes.push(store.getSession().tabs[0]?.values.value)
  )
  persistence.start()
  store.setValue('tab', false, 'value', 'a')
  t.mock.timers.tick(100)
  store.setValue('tab', false, 'value', 'b')
  t.mock.timers.tick(100)
  assert.deepEqual(writes, [undefined])
  t.mock.timers.tick(50)
  assert.deepEqual(writes, [undefined, 'b'])
  store.queueValue('tab', false, 'value', 'c')
  persistence.flush()
  assert.deepEqual(writes, [undefined, 'b', 'c'])
  store.setValue('tab', false, 'value', 'd')
  store.setSession((session) => ({ ...session, activeGroupId: 'other' }))
  assert.deepEqual(writes, [undefined, 'b', 'c', 'd'])
  store.queueValue('tab', false, 'value', 'e')
  persistence.stop()
  assert.deepEqual(writes, [undefined, 'b', 'c', 'd', 'e'])
  t.mock.timers.tick(1000)
  assert.equal(writes.length, 5)
})

test('continuous changes are saved within a maximum wait', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = new WorkbenchSessionStore()
  store.restore(
    openTab(emptyWorkbench, { kind: 'ideas', entityId: 'all' }, 'tab', { permanent: true })
  )
  const writes: unknown[] = []
  const persistence = new SessionPersistence(store, () =>
    writes.push(store.getSession().tabs[0]?.values.title)
  )
  persistence.start()
  store.queueValue('tab', false, 'title', 'Edited')
  for (let elapsed = 0; elapsed < 2000; elapsed += 100) {
    store.queueValue('tab', false, 'scrollTop', elapsed)
    t.mock.timers.tick(100)
  }
  assert.ok(writes.includes('Edited'))
  assert.ok(writes.length <= 4)
  persistence.stop()
})
