import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import type { ConversationModelTarget } from '../../../src/shared/modelTargets.ts'
import { defaultProviderConfig, type ProviderStatus } from '../../../src/shared/providers.ts'
import { AgentRunSlot } from '../../../src/main/AgentRunSlot.ts'
import { claudeCodeModels } from '../../../src/main/providers/claudeCode/ClaudeCodeProcess.ts'
import { ClaudeCodeProvider } from '../../../src/main/providers/claudeCode/ClaudeCodeProvider.ts'
import { ProviderManager } from '../../../src/main/providers/ProviderManager.ts'
import { openProviderStore } from '../../support/providerStore.ts'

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
    rateLimits: { primary: { usedPercent: 10 } }
  }))
  const lookup = t.mock.method(globalThis, 'fetch', async () => new Response('2.0.0'))
  const store = await openProviderStore(directory, storage)
  await store.configure('claude', {
    ...defaultProviderConfig('claude'),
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

test('a healthy provider connects Conversations without another check or update lookup', async (t) => {
  const { manager, inspections, allowanceReads, lookups } = await claudeFixture(t)
  await manager.check('claude', true)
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
  await manager.check('claude', true)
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
  await manager.check('claude', false)
  await manager.check('claude', false)
  assert.equal(allowanceReads(), 1)
  assert.equal(status().allowance?.rateLimits?.primary?.usedPercent, 10)
  t.mock.timers.tick(15_000)
  await manager.check('claude', false)
  assert.equal(allowanceReads(), 2)
})

test('an update is offered by its own lookup and withdrawn once the CLI is current', async (t) => {
  const { manager, status, cli, lookups } = await claudeFixture(t)
  await manager.check('claude', false)
  assert.equal(lookups(), 0)
  assert.equal(status().update, null)
  await manager.findUpdate('claude')
  assert.equal(lookups(), 1)
  assert.deepEqual(status().update, { latest: '2.0.0', command: 'claude update' })
  cli.version = '2.0.0'
  await manager.check('claude', false)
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

test('Ollama models are inspected concurrently, and a healthy server is not inspected again', async (t) => {
  const names = Array.from({ length: 20 }, (_, index) => `model-${index}`)
  let catalogs = 0
  let inspecting = 0
  let mostInspecting = 0
  let offered = names
  const server = createServer(async (request, response) => {
    request.resume()
    const reply = (value: object): void => void response.end(JSON.stringify(value))
    switch (request.url) {
      case '/api/version':
        return reply({ version: '1.0.0' })
      case '/api/tags':
        catalogs++
        return reply({ models: names.map((name) => ({ name })) })
      case '/v1/models':
        return reply({ data: offered.map((id) => ({ id })) })
      default:
        mostInspecting = Math.max(mostInspecting, ++inspecting)
        await delay(10)
        inspecting--
        return reply({ capabilities: ['completion', 'tools'] })
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const directory = await mkdtemp(join(tmpdir(), 'cubit-ollama-checks-'))
  const store = await openProviderStore(directory, storage)
  await store.configure('ollama', {
    ...defaultProviderConfig('ollama'),
    port: address.port,
    // Keeps a check from starting an Ollama that is installed on this computer.
    executable: join(directory, 'missing')
  })
  await store.configure('codex', { ...defaultProviderConfig('codex'), enabled: false })
  const manager = new ProviderManager(store, new AgentRunSlot())
  t.after(async () => {
    await manager.shutdown()
    server.closeAllConnections()
    server.close()
    await rm(directory, { recursive: true, force: true })
  })
  // Local models run through Codex, so a connection that found its model stops at disabled Codex.
  const connect = (): Promise<unknown> =>
    manager.connectReadOnly(
      { providerId: 'ollama', modelId: 'model-3', effort: null },
      directory,
      signal
    )

  await manager.check('ollama', false)
  const status = manager.statuses().find(({ id }) => id === 'ollama')!
  assert.deepEqual(
    status.models.map(({ id }) => id),
    names
  )
  assert.ok(mostInspecting > 1 && mostInspecting <= 6, `${mostInspecting} concurrent requests`)

  await assert.rejects(connect(), /Enable Codex before planning/)
  assert.equal(catalogs, 1)

  // Nothing reports that an external server changed or stopped, so each connection asks it.
  offered = names.slice(0, 3)
  await assert.rejects(connect(), /Model Target is unavailable/)
  assert.equal(catalogs, 2)
  offered = names
  await manager.check('ollama', false)
  server.closeAllConnections()
  server.close()
  await assert.rejects(connect(), /Model Target is unavailable/)
})
