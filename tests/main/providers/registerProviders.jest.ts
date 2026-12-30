import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  defaultProviderConfig,
  providerIds,
  type ProviderReply
} from '../../../src/shared/providers.ts'
import { ActiveWorkRegistry } from '../../../src/main/activeWork/ActiveWorkRegistry.ts'
import { AgentRunSlot } from '../../../src/main/AgentRunSlot.ts'
import { openSettings } from '../../support/settings'
import type { TrustedIpc } from '../../../src/main/TrustedIpc.ts'

const showOpenDialog = jest.fn()
jest.mock('electron', () => ({
  dialog: { showOpenDialog },
  shell: {},
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(`encrypted:${value}`),
    decryptString: (value: Buffer) => value.toString().slice(10)
  }
}))

import type { ProviderManager } from '../../../src/main/providers/ProviderManager.ts'
import {
  connectProviders,
  registerProviders
} from '../../../src/main/providers/registerProviders.ts'

let directory: string
let request: (input: unknown) => Promise<ProviderReply>

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-providers-ipc-'))
  const settings = await openSettings(directory)
  const ipc = {
    handle: (_channel: string, handler: typeof request) => (request = handler),
    broadcast: jest.fn()
  } as unknown as TrustedIpc
  const manager = await registerProviders(
    ipc,
    directory,
    settings,
    new AgentRunSlot(),
    new ActiveWorkRegistry(() => {})
  )
  settings.connect(manager.settingsHooks)
})
afterEach(() => rm(directory, { recursive: true, force: true }))

test('rejected provider commands say why', async () => {
  const executable = join(directory, 'missing-codex')
  const configured = await request({
    action: 'configure',
    id: 'codex',
    config: { ...defaultProviderConfig(), executable }
  })
  expect(configured.error).toContain('Executable was not found.')
  expect(configured.statuses.find(({ id }) => id === 'codex')?.config.executable).not.toBe(
    executable
  )
  expect((await request({ action: 'login', id: 'claude' })).error).toBe(
    'Only Codex signs in through Cubit.'
  )
  expect((await request({ action: 'unknown' })).error).toBe('Invalid provider request.')
})

test('only a file that holds nothing but an API key is imported', async () => {
  const path = join(directory, 'key.txt')
  showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path] })
  await writeFile(path, 'my key is secret-value-1234567890')
  const rejected = await request({ action: 'importCredential', id: 'codex' })
  expect(rejected.error).toBe('Choose a text file that contains only an API key.')
  expect(rejected.statuses.find(({ id }) => id === 'codex')?.hasCredential).toBe(false)

  await writeFile(path, 'secret-value-1234567890\n')
  const imported = await request({ action: 'importCredential', id: 'codex' })
  expect(imported.ok).toBe(true)
  expect(imported.statuses.find(({ id }) => id === 'codex')?.hasCredential).toBe(true)
  expect(JSON.stringify(imported)).not.toContain('secret-value')
})

test('CLI updates are looked up after startup and then twice a day, never by a check', async () => {
  jest.useFakeTimers()
  try {
    const finished: Array<() => void> = []
    const manager = {
      discover: jest.fn(async () => {}),
      check: jest.fn(() => new Promise<void>((resolve) => finished.push(resolve))),
      findUpdate: jest.fn(async () => {})
    }
    const connected = connectProviders(manager as unknown as ProviderManager)
    await jest.advanceTimersByTimeAsync(1000)
    expect(manager.findUpdate).not.toHaveBeenCalled()
    finished.forEach((finish) => finish())
    await connected
    expect(manager.findUpdate.mock.calls).toEqual(providerIds.map((id) => [id]))
    await jest.advanceTimersByTimeAsync(12 * 60 * 60 * 1000)
    expect(manager.findUpdate).toHaveBeenCalledTimes(2 * providerIds.length)
    expect(manager.check).toHaveBeenCalledTimes(providerIds.length)
  } finally {
    jest.useRealTimers()
  }
})
