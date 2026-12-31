import { snapshotPublisher } from '../../../src/main/snapshotPublisher.ts'
import { providerReplySchema } from '../../../src/shared/providers.ts'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { ConversationModelTarget } from '../../../src/shared/modelTargets.ts'
import { defaultProviderConfig, type ProviderStatus } from '../../../src/shared/providers.ts'
import { AgentRunSlot } from '../../../src/main/AgentRunSlot.ts'
import { claudeCodeModels } from '../../../src/main/providers/claudeCode/ClaudeCodeProcess.ts'
import { ClaudeCodeProvider } from '../../../src/main/providers/claudeCode/ClaudeCodeProvider.ts'
import { ProviderManager } from '../../../src/main/providers/ProviderManager.ts'
import { openProviderStore } from '../../support/providerStore.ts'
import { waitFor } from '../../support/waitFor.ts'

const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
const opus: ConversationModelTarget = { providerId: 'claude', modelId: 'opus', effort: 'high' }
const signal = new AbortController().signal

interface ClaudeFixture {
  manager: ProviderManager
  status: () => ProviderStatus
  /** The version that the CLI reports. */
  cli: { version: string }
  inspections: () => number
  allowanceReads: () => number
  lookups: () => number
}

/** A manager whose Claude Code answers its probes in memory and offers release 2.0.0. */
async function claudeFixture(t: TestContext): Promise<ClaudeFixture> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-provider-checks-'))
  // A path that counts as a native installation, which has a release to look up, on every platform.
  const executable = join(directory, '.local', 'share', 'claude', 'claude.exe')
  await mkdir(dirname(executable), { recursive: true })
  await writeFile(executable, '', { mode: 0o755 })
  const cli = { version: '1.0.0' }
  const inspect = t.mock.method(
    ClaudeCodeProvider.prototype,
    'inspect',
    async function (this: ClaudeCodeProvider) {
      await this.connect()
      return { version: cli.version, authenticated: true, models: claudeCodeModels }
    }
  )
  const readAllowance = t.mock.method(ClaudeCodeProvider.prototype, 'readAllowance', async () => ({
    groups: [
      {
        id: 'claude',
        name: null,
        kind: 'plan' as const,
        windows: [
          {
            id: 'primary',
            name: null,
            usedPercent: 10,
            windowDurationMins: 300,
            resetsAt: null,
            readAt: new Date().toISOString()
          }
        ]
      }
    ]
  }))
  const lookup = t.mock.method(globalThis, 'fetch', async () => new Response('2.0.0'))
  const store = await openProviderStore(directory, storage)
  await store.configure('claude', {
    ...defaultProviderConfig(),
    executable,
    home: directory
  })
  const manager = new ProviderManager(store, new AgentRunSlot())
  t.after(async () => {
    await manager.shutdown()
    await rm(directory, { recursive: true, force: true })
  })
  return {
    manager,
    status: () => manager.statuses().find(({ id }) => id === 'claude')!,
    cli,
    inspections: () => inspect.mock.callCount(),
    allowanceReads: () => readAllowance.mock.callCount(),
    lookups: () => lookup.mock.callCount()
  }
}

test('provider events publish busy and settled snapshots once per observable change', async (t) => {
  const { manager } = await claudeFixture(t)
  const events: ProviderStatus[] = []
  manager.onChanged = snapshotPublisher(
    () => ({
      ok: true as const,
      statuses: manager.statuses(),
      defaultTarget: manager.defaultConversationTarget()
    }),
    providerReplySchema,
    (reply) => events.push(reply.statuses.find((status) => status.id === 'claude')!)
  )
  await manager.check('claude')
  assert.ok(events.some((status) => status.busy))
  assert.equal(events.at(-1)?.busy, false)
  assert.equal(events.at(-1)?.health, 'healthy')
  const count = events.length
  manager.onChanged()
  assert.equal(events.length, count)
  await manager.stop('claude')
  assert.equal(events.at(-1)?.connection, 'stopped')
})

test('a healthy provider connects Conversations without another check or update lookup', async (t) => {
  const { manager, inspections, allowanceReads, lookups } = await claudeFixture(t)
  await manager.check('claude')
  for (let connection = 0; connection < 4; connection++) {
    const { process, model, effort } = await manager.connectConversation(opus, signal)
    assert.equal(process.running, true)
    assert.deepEqual([model, effort], ['opus', 'high'])
  }
  assert.equal(inspections(), 1)
  assert.equal(allowanceReads(), 1)
  assert.equal(lookups(), 0)
})

test('a provider is checked again once its process stopped or its last check is old', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { manager, inspections } = await claudeFixture(t)
  await manager.connectConversation(opus, signal)
  assert.equal(inspections(), 1)
  const { process } = await manager.connectConversation(opus, signal)
  await process.stop()
  assert.equal((await manager.connectConversation(opus, signal)).process.running, true)
  assert.equal(inspections(), 2)
  t.mock.timers.tick(14 * 60 * 1000)
  await manager.connectConversation(opus, signal)
  assert.equal(inspections(), 2)
  t.mock.timers.tick(60 * 1000)
  await manager.connectConversation(opus, signal)
  assert.equal(inspections(), 3)
})

test('an unknown model or effort is checked again and then refused', async (t) => {
  const { manager, inspections } = await claudeFixture(t)
  await manager.check('claude')
  await assert.rejects(
    manager.connectConversation({ ...opus, modelId: 'missing' }, signal),
    /Model Target is unavailable/
  )
  await assert.rejects(
    manager.connectConversation({ ...opus, effort: 'missing' }, signal),
    /reasoning effort is unavailable/
  )
  assert.equal(inspections(), 3)
})

test('a check reuses account limits that were read moments ago', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { manager, status, allowanceReads } = await claudeFixture(t)
  await manager.check('claude')
  await manager.check('claude')
  assert.equal(allowanceReads(), 1)
  assert.equal(status().allowance?.groups[0].windows[0].usedPercent, 10)
  t.mock.timers.tick(15_000)
  await manager.check('claude')
  assert.equal(allowanceReads(), 2)
})

test('an update is offered by its own lookup and withdrawn once the CLI is current', async (t) => {
  const { manager, status, cli, lookups } = await claudeFixture(t)
  await manager.check('claude')
  assert.equal(lookups(), 0)
  assert.equal(status().update, null)
  await manager.findUpdate('claude')
  assert.equal(lookups(), 1)
  assert.deepEqual(status().update, { latest: '2.0.0', command: 'claude update' })
  cli.version = '2.0.0'
  await manager.check('claude')
  assert.equal(status().update, null)
  assert.equal(lookups(), 1)
})

test('status without secrets is returned without a copy', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-redact-'))
  try {
    const store = await openProviderStore(directory, storage)
    const value = { output: 'plain' }
    assert.equal(store.redact(value), value)
    await store.setCredential('secret-api-key')
    assert.deepEqual(store.redact({ output: 'echo secret-api-key' }), {
      output: 'echo [redacted]'
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('concurrent checks share one inspection, and stopping the provider ends them', async (t) => {
  const { manager, status } = await claudeFixture(t)
  const inspect = t.mock.method(
    ClaudeCodeProvider.prototype,
    'inspect',
    (stopped: AbortSignal) =>
      new Promise<never>((_resolve, reject) =>
        stopped.addEventListener('abort', () => reject(stopped.reason), { once: true })
      )
  )
  const check = manager.check('claude')
  const joined = manager.check('claude')
  const abandoned = assert.rejects(manager.check('claude', AbortSignal.abort()), {
    name: 'AbortError'
  })
  await waitFor(() => inspect.mock.callCount() > 0)
  assert.equal(status().busy, true)
  await manager.stop('claude')
  await Promise.all([check, joined, abandoned])
  assert.equal(inspect.mock.callCount(), 1)
  assert.equal(status().busy, false)
  assert.equal(status().running, false)
  await manager.shutdown()
  await assert.rejects(manager.check('claude'), /shutting down/)
})

test('a failed or abandoned check leaves the process of a running Turn alone', async (t) => {
  const { manager, status } = await claudeFixture(t)
  await manager.check('claude')
  const { process } = await manager.connectConversation(opus, signal)
  const inspect = t.mock.method(ClaudeCodeProvider.prototype, 'inspect', async () => {
    throw new Error('Status timed out.')
  })
  const busy = t.mock.getter(process, 'busy', () => true)
  await manager.check('claude')
  assert.equal(status().health, 'unavailable')
  assert.equal(process.running, true)

  // An idle process survives a check that only its caller abandoned, but not a failed one.
  busy.mock.mockImplementation(() => false)
  await assert.rejects(manager.check('claude', AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(process.running, true)
  await manager.check('claude')
  assert.equal(process.running, false)
  assert.equal(inspect.mock.callCount(), 2)
})

test('a check that joined an abandoned one checks the provider itself', async (t) => {
  const { manager, status } = await claudeFixture(t)
  let hang = true
  const inspect = t.mock.method(
    ClaudeCodeProvider.prototype,
    'inspect',
    async function (this: ClaudeCodeProvider, stopped: AbortSignal) {
      if (hang)
        await new Promise((_resolve, reject) =>
          stopped.addEventListener('abort', () => reject(stopped.reason), { once: true })
        )
      await this.connect()
      return { version: '1.0.0', authenticated: true, models: claudeCodeModels }
    }
  )
  const caller = new AbortController()
  const abandoned = assert.rejects(manager.check('claude', caller.signal), { name: 'AbortError' })
  const joined = [
    manager.connectConversation(opus, signal),
    manager.connectConversation(opus, signal)
  ]
  await waitFor(() => inspect.mock.callCount() === 1)
  hang = false
  caller.abort()
  await abandoned
  for (const { process } of await Promise.all(joined)) assert.equal(process.running, true)
  assert.equal(status().health, 'healthy')
  assert.equal(inspect.mock.callCount(), 2)
})

test('a read-only run uses the runtime that the provider already started', async (t) => {
  const { manager, inspections } = await claudeFixture(t)
  await manager.check('claude')
  const { process } = await manager.connectConversation(opus, signal)
  assert.equal(await manager.connectReadOnly(opus, tmpdir(), signal), process)
  assert.equal(inspections(), 1)
})

test('an update is listed as active work until it ends, also when it fails', async (t) => {
  const { manager, status } = await claudeFixture(t)
  await manager.check('claude')
  await manager.findUpdate('claude')
  await rm(status().executable!)
  manager.connect({ conversationActive: () => false, codexExited: () => {} })
  const lists: string[][] = []
  manager.onChanged = () => {
    lists.push(manager.activeWork().map(({ activity, providerId }) => `${activity} ${providerId}`))
  }
  await manager.update('claude')
  assert.ok(status().lastFailure)
  assert.ok(lists.some(([work]) => work === 'updating claude'))
  assert.deepEqual(lists.at(-1), [])
})

test('live values are tracked independently from full reads and per window', async () => {
  const { newProviderRuntime } = await import('../../../src/main/providers/ProviderRuntime.ts')
  const { trackAllowance, readAllowance, wasAllowanceReadRecently } =
    await import('../../../src/main/providers/providerAllowances.ts')
  const runtime = newProviderRuntime('codex')
  let listener: (message: unknown) => void = () => {}
  const process = {
    onMessage: (callback: (message: unknown) => void) => {
      listener = callback
    }
  } as unknown as import('../../../src/main/providers/AgentRuntimeProcess.ts').AgentRuntimeProcess
  let changes = 0
  trackAllowance('codex', runtime, process, () => changes++)
  const emit = (id: string, value: number): void =>
    listener({
      method: 'account/rateLimits/updated',
      params: { rateLimits: { limitId: id, primary: { usedPercent: value } } }
    })
  emit('codex', 10)
  assert.equal(wasAllowanceReadRecently(runtime), false)
  emit('other', 20)
  const other = runtime.status.allowance!.groups[1].windows[0]
  const answer = {
    groups: runtime.status.allowance!.groups.map((group) => ({
      ...group,
      windows: group.windows.map((window) => ({ ...window, usedPercent: 70 }))
    }))
  }
  await readAllowance(
    'codex',
    {
      readAllowance: async () => answer
    } as unknown as import('../../../src/main/providers/Provider.ts').Provider,
    runtime,
    signal
  )
  assert.equal(wasAllowanceReadRecently(runtime), true)
  emit('codex', 10)
  assert.equal(runtime.status.allowance!.groups[0].windows[0].usedPercent, 70)
  assert.equal(changes, 2)
  const otherAfterRead = runtime.status.allowance!.groups[1].windows[0]
  emit('codex', 11)
  assert.equal(runtime.status.allowance!.groups[0].windows[0].usedPercent, 11)
  assert.deepEqual(runtime.status.allowance!.groups[1].windows[0], otherAfterRead)
  assert.equal(other.usedPercent, 20)
})

test('reading errors are typed and never expose provider output', async () => {
  const { newProviderRuntime } = await import('../../../src/main/providers/ProviderRuntime.ts')
  const { readAllowance, AllowanceReadingError } =
    await import('../../../src/main/providers/providerAllowances.ts')
  const runtime = newProviderRuntime('codex')
  const provider = {
    readAllowance: async () => {
      throw new Error('secret raw output')
    }
  } as unknown as import('../../../src/main/providers/Provider.ts').Provider
  await readAllowance('codex', provider, runtime, signal)
  assert.equal(runtime.status.allowanceStatus?.reason, 'failed')
  assert.equal(JSON.stringify(runtime.status).includes('secret'), false)
  provider.readAllowance = async () => {
    throw new AllowanceReadingError({ reason: 'unsupportedVersion', neededVersion: '1.5.22' })
  }
  await readAllowance('codex', provider, runtime, signal)
  assert.equal(runtime.status.allowanceStatus?.reason, 'unsupportedVersion')

  const known = { groups: [] }
  runtime.status.allowance = known
  await readAllowance('codex', provider, runtime, signal)
  assert.equal(runtime.status.allowance, known)
})

test('failed full reads count toward the refresh interval, but aborted reads do not', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { newProviderRuntime } = await import('../../../src/main/providers/ProviderRuntime.ts')
  const { readAllowance, wasAllowanceReadRecently, AllowanceReadingError } =
    await import('../../../src/main/providers/providerAllowances.ts')
  const provider = {
    readAllowance: async () => {
      throw new AllowanceReadingError({ reason: 'notRunning' })
    }
  } as unknown as import('../../../src/main/providers/Provider.ts').Provider
  const runtime = newProviderRuntime('codex')
  await readAllowance('codex', provider, runtime, signal)
  assert.equal(runtime.status.allowanceStatus?.reason, 'notRunning')
  assert.equal(runtime.lastAllowanceReadAt, runtime.status.allowanceStatus?.at)
  assert.equal(wasAllowanceReadRecently(runtime), true)
  t.mock.timers.tick(15_000)
  assert.equal(wasAllowanceReadRecently(runtime), false)

  const abortedRuntime = newProviderRuntime('codex')
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(readAllowance('codex', provider, abortedRuntime, controller.signal), {
    name: 'AbortError'
  })
  assert.equal(abortedRuntime.lastAllowanceReadAt, undefined)
  assert.equal(wasAllowanceReadRecently(abortedRuntime), false)
  assert.equal(abortedRuntime.status.allowanceReading, false)

  provider.readAllowance = async () => ({ reason: 'notReported' })
  await assert.rejects(readAllowance('codex', provider, abortedRuntime, controller.signal), {
    name: 'AbortError'
  })
  assert.equal(wasAllowanceReadRecently(abortedRuntime), false)
})
