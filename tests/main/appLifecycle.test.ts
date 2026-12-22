import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { AppLifecycle, type LifecycleServices } from '../../src/main/AppLifecycle.ts'

function fixture(overrides: Partial<LifecycleServices> = {}): {
  lifecycle: AppLifecycle
  calls: string[]
  close: () => boolean
  closeMainWindow: () => boolean
} {
  const calls: string[] = []
  const record = (name: string) => (): void => void calls.push(name)
  const recordAsync = (name: string) => async (): Promise<void> => void calls.push(name)
  const lifecycle = new AppLifecycle({
    runActive: () => false,
    confirmStoppingRun: () => {
      calls.push('confirm')
      return true
    },
    closeTerminals: record('terminals'),
    closeIntegrations: recordAsync('integrations'),
    shutdownProviders: recordAsync('providers'),
    preserveWindows: recordAsync('windows'),
    closeSettings: record('settings'),
    closeDiagnostics: recordAsync('diagnostics'),
    resetSavedData: recordAsync('reset'),
    relaunch: record('relaunch'),
    quit: record('quit'),
    installUpdate: record('install'),
    ...overrides
  })
  const prevented = (send: (event: { preventDefault: () => void }) => void): boolean => {
    let stopped = false
    send({ preventDefault: () => (stopped = true) })
    return stopped
  }
  return {
    lifecycle,
    calls,
    close: () => prevented((event) => lifecycle.beforeQuit(event)),
    closeMainWindow: () =>
      prevented((event) => lifecycle.beforeMainWindowClose(event, undefined as never))
  }
}

test('quitting stops every service once, then lets the application close', async () => {
  const { calls, close, lifecycle } = fixture()
  assert.equal(close(), true)
  assert.equal(lifecycle.closing, true)
  assert.equal(close(), true)
  await settle()
  assert.deepEqual(calls, [
    'terminals',
    'integrations',
    'providers',
    'windows',
    'diagnostics',
    'quit'
  ])
  assert.equal(close(), false)
})

test('a service that fails to stop does not keep the application open', async () => {
  const fail = async (): Promise<void> => {
    throw new Error('Stuck.')
  }
  const { calls, close } = fixture({ closeIntegrations: fail, closeDiagnostics: fail })
  close()
  await settle()
  assert.equal(calls.at(-1), 'quit')
})

test('an active Run keeps the application open until stopping it is confirmed once', async () => {
  let confirmed = false
  let asked = 0
  const { calls, close, closeMainWindow } = fixture({
    runActive: () => true,
    confirmStoppingRun: () => {
      asked++
      return confirmed
    }
  })
  assert.equal(closeMainWindow(), true)
  assert.equal(close(), true)
  assert.deepEqual(calls, [])
  confirmed = true
  assert.equal(closeMainWindow(), true)
  assert.deepEqual(calls, ['quit'])
  close()
  await settle()
  assert.equal(asked, 3)
  assert.equal(calls.at(-1), 'quit')
})

test('an update is installed only by the quit that requested it', async () => {
  let confirmed = false
  const { calls, close, lifecycle } = fixture({
    runActive: () => true,
    confirmStoppingRun: () => confirmed
  })
  lifecycle.installUpdate()
  close()
  confirmed = true
  close()
  await settle()
  assert.equal(calls.includes('install'), false)

  const accepted = fixture()
  accepted.lifecycle.installUpdate()
  accepted.close()
  await settle()
  assert.equal(accepted.calls.at(-1), 'install')
})

test('reset deletes saved data only after every writer has stopped', async () => {
  const { calls, lifecycle } = fixture()
  await lifecycle.reset()
  assert.deepEqual(calls, [
    'terminals',
    'integrations',
    'providers',
    'settings',
    'diagnostics',
    'reset',
    'relaunch'
  ])
  await assert.rejects(lifecycle.reset(), /already shutting down/)
})

test('reset refuses during a Run and keeps saved data when a writer cannot stop', async () => {
  const busy = fixture({ runActive: () => true })
  await assert.rejects(busy.lifecycle.reset(), /Stop the active Implementation Run/)
  assert.deepEqual(busy.calls, [])

  const stuck = fixture({
    shutdownProviders: async () => {
      throw new Error('Stuck.')
    }
  })
  await assert.rejects(stuck.lifecycle.reset(), /Stuck/)
  assert.equal(stuck.calls.includes('reset'), false)
  assert.equal(stuck.lifecycle.closing, false)
})
