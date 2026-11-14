import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProviderManager } from '../src/main/providers/ProviderManager.ts'
import { ProviderStore } from '../src/main/providers/ProviderStore.ts'

test('Implementation and proposal Runs share one application slot', async () => {
  const manager = new ProviderManager(
    new ProviderStore('', {
      isEncryptionAvailable: () => false,
      encryptString: () => Buffer.alloc(0),
      decryptString: () => ''
    })
  )
  const runId = crypto.randomUUID()
  manager.claimImplementationRun(runId)
  assert.throws(() => manager.claimImplementationRun(crypto.randomUUID()), /already active/)
  await assert.rejects(
    manager.startDifficultyEstimate({
      action: 'startDifficultyEstimate',
      runId: crypto.randomUUID(),
      workItemId: crypto.randomUUID(),
      provider: 'ollama',
      model: 'model',
      cwd: '',
      workItemName: '',
      workItemDescription: ''
    }),
    /already active/
  )
  manager.releaseImplementationRun(runId)
  manager.claimImplementationRun(crypto.randomUUID())
})
