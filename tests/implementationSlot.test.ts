import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProviderManager } from '../src/main/providers/ProviderManager.ts'
import { ProviderStore } from '../src/main/providers/ProviderStore.ts'
import { SettingsStore } from '../src/main/settings/SettingsStore.ts'

test('Implementation Runs share one application slot', () => {
  const manager = new ProviderManager(
    new ProviderStore(
      '',
      {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.alloc(0),
        decryptString: () => ''
      },
      new SettingsStore('')
    )
  )
  const runId = crypto.randomUUID()
  manager.claimImplementationRun(runId)
  assert.throws(() => manager.claimImplementationRun(crypto.randomUUID()), /already active/)
  manager.releaseImplementationRun(runId)
  manager.claimImplementationRun(crypto.randomUUID())
})
