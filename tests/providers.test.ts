import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { z } from 'zod'
import {
  defaultProviderConfig,
  providerRequestSchema,
  providerReplySchema,
  type ProviderStatus
} from '../src/shared/providers.ts'
import {
  allowanceSchema,
  codexInitializeParams,
  loginStartSchema,
  modelsPageSchema
} from '../src/main/providers/protocol.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { ProviderStore } from '../src/main/providers/ProviderStore.ts'
import { ProviderManager } from '../src/main/providers/ProviderManager.ts'
import { discoverExecutable, providerEnvironment } from '../src/main/providers/discovery.ts'

const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value.split('').reverse().join('')),
  decryptString: (value: Buffer) => value.toString().split('').reverse().join('')
}

test('IPC rejects arbitrary commands and secret fields; catalogs are dynamic; missing usage is not zero', () => {
  assert.equal(codexInitializeParams.capabilities.experimentalApi, true)
  assert.equal(
    providerRequestSchema.safeParse({ action: 'exec', command: 'whoami' }).success,
    false
  )
  assert.equal(providerRequestSchema.safeParse({ action: 'login', id: 'codex' }).success, true)
  assert.equal(
    loginStartSchema.safeParse({
      type: 'chatgpt',
      loginId: 'login',
      authUrl: 'http://chatgpt.com/login'
    }).success,
    false
  )
  assert.equal(
    providerRequestSchema.safeParse({ action: 'start', id: 'codex', secret: 'secret' }).success,
    false
  )
  assert.equal(
    providerRequestSchema.safeParse({
      action: 'configure',
      id: 'ollama',
      config: { ...defaultProviderConfig('ollama'), port: 65536 }
    }).success,
    false
  )
  assert.equal(
    providerRequestSchema.safeParse({
      action: 'configure',
      id: 'codex',
      config: { ...defaultProviderConfig('codex'), executable: 'bad\0path' }
    }).success,
    false
  )
  assert.equal(
    providerRequestSchema.safeParse({
      action: 'configure',
      id: 'antigravity',
      config: { ...defaultProviderConfig('antigravity'), executable: 'bad\0path' }
    }).success,
    false
  )
  assert.equal(
    providerRequestSchema.safeParse({ action: 'start', id: 'antigravity', secret: 'secret' })
      .success,
    false
  )
  assert.equal(allowanceSchema.parse({}).rateLimits, undefined)
  assert.equal(
    allowanceSchema.parse({ rateLimits: { primary: { usedPercent: 0 } } }).rateLimits?.primary
      ?.usedPercent,
    0
  )
  assert.equal(
    allowanceSchema.safeParse({ rateLimits: { primary: { usedPercent: '0' } } }).success,
    false
  )
  const page = modelsPageSchema.parse({
    data: [
      {
        model: 'future-model',
        displayName: 'Future',
        supportedReasoningEfforts: [{ reasoningEffort: 'future-effort' }]
      }
    ],
    nextCursor: 'page-2'
  })
  assert.equal(page.data[0].supportedReasoningEfforts[0].reasoningEffort, 'future-effort')
})

test('read-only Agent Run startup reports a safe directory error', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-run-'))
  const manager = new ProviderManager(new ProviderStore(directory, storage))
  try {
    await assert.rejects(
      manager.startDifficultyEstimate({
        action: 'startDifficultyEstimate',
        runId: crypto.randomUUID(),
        workItemId: crypto.randomUUID(),
        workItemName: 'Estimate a task',
        workItemDescription: 'Use repository evidence.',
        provider: 'ollama',
        model: 'model',
        cwd: join(directory, 'missing')
      }),
      /Choose an existing absolute project directory\./
    )
    await assert.rejects(
      manager.startImplementationPlan({
        action: 'startImplementationPlan',
        runId: crypto.randomUUID(),
        workItemId: crypto.randomUUID(),
        workItemName: 'Plan a task',
        workItemDescription: 'Use repository evidence.',
        difficultyEstimate: {
          difficulty: 'easy',
          modelCategory: 'balanced',
          reasoningEffort: 'medium',
          rationale: 'A bounded change.',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 45 }
        },
        target: { providerId: 'ollama', modelId: 'model', effort: null },
        cwd: join(directory, 'missing')
      }),
      /Choose an existing absolute project directory\./
    )
  } finally {
    await manager.shutdown()
    await rm(directory, { recursive: true, force: true })
  }
})

test('provider settings persist independently; credentials are encrypted and redacted, insecure storage fails closed', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-store-'))
  try {
    const store = new ProviderStore(directory, storage)
    await store.load()
    await Promise.all([
      store.configure('codex', { ...defaultProviderConfig('codex'), enabled: false }),
      store.configure('antigravity', { ...defaultProviderConfig('antigravity'), enabled: false }),
      store.configure('ollama', { ...defaultProviderConfig('ollama'), port: 11435 }),
      store.configure('lmstudio', { ...defaultProviderConfig('lmstudio'), port: 1235 }),
      store.setCredential('secret-api-key')
    ])
    assert.equal(
      (await readFile(join(directory, 'providers.json'), 'utf8')).includes('secret-api-key'),
      false
    )
    const restored = new ProviderStore(directory, storage)
    await restored.load()
    assert.equal(restored.config('codex').enabled, false)
    assert.equal(restored.config('antigravity').enabled, false)
    assert.equal(restored.config('ollama').port, 11435)
    assert.equal(restored.config('lmstudio').port, 1235)
    assert.equal(restored.credential(), 'secret-api-key')
    assert.deepEqual(restored.redact({ output: 'echo secret-api-key' }), {
      output: 'echo [redacted]'
    })
    const insecure = new ProviderStore(directory, {
      ...storage,
      getSelectedStorageBackend: () => 'basic_text'
    })
    await assert.rejects(insecure.setCredential('secret'), /unavailable/)
    await writeFile(join(directory, 'providers.json'), 'corrupt')
    await assert.rejects(restored.load(), /could not be loaded/)
    assert.equal(await readFile(join(directory, 'providers.json'), 'utf8'), 'corrupt')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('JSON-lines subprocess validates fragmented UTF-8, discards secret diagnostics, times out, and cancels', async () => {
  const script = `
    const rl = require('node:readline').createInterface({input:process.stdin});
    process.stderr.write('secret-api-key');
    rl.on('line', line => {
      const {id, method} = JSON.parse(line);
      if (method === 'wait') return;
      if (method === 'error') return process.stdout.write(JSON.stringify({id, error:{code:-42,message:'secret-api-key'}})+'\\n');
      const result = Buffer.from(JSON.stringify({id,result:{name:'模型'}})+'\\n');
      for (const byte of result) process.stdout.write(Buffer.from([byte]));
    });
  `
  const child = new OwnedProcess(
    process.execPath,
    ['-e', script],
    process.env,
    tmpdir(),
    true,
    () => {}
  )
  try {
    assert.deepEqual(await child.request('echo', {}, z.object({ name: z.string() })), {
      name: '模型'
    })
    await assert.rejects(
      child.request('error', {}, z.object({})),
      (error: Error) => error.message.includes('-42') && !error.message.includes('secret-api-key')
    )
    await assert.rejects(child.request('wait', {}, z.object({}), 20), /timed out/)
    const pending = assert.rejects(child.request('wait', {}, z.object({})), /cancelled/)
    await child.stop()
    await pending
    assert.equal(child.running, false)
    await child.stop()
  } finally {
    await child.stop()
  }
})

test('invalid and oversized JSON-lines terminate the subprocess and reject pending work', async () => {
  for (const output of ["'not-json\\n'", "'x'.repeat(5 * 1024 * 1024)"]) {
    const child = new OwnedProcess(
      process.execPath,
      [
        '-e',
        `process.stdin.once('data',()=>process.stdout.write(${output})); setInterval(()=>{},1000)`
      ],
      process.env,
      tmpdir(),
      true,
      () => {}
    )
    try {
      await assert.rejects(child.request('read', {}, z.object({})), /invalid or oversized/)
      await child.stop()
      assert.equal(child.running, false)
    } finally {
      await child.stop()
    }
  }
})

test('spawn failure is bounded and safe', async () => {
  const child = new OwnedProcess(
    join(tmpdir(), 'missing-cubit-executable'),
    [],
    process.env,
    tmpdir(),
    true,
    () => {}
  )
  await assert.rejects(child.request('read', {}, z.object({})), /stopped|launch|exited/)
  await child.stop()
})

test('stopping a runtime also terminates its child processes', async () => {
  const script = `
    const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {stdio:'ignore'});
    require('node:readline').createInterface({input:process.stdin}).on('line', line => {
      const {id} = JSON.parse(line);
      process.stdout.write(JSON.stringify({id,result:{pid:child.pid}})+'\\n');
    });
  `
  const runtime = new OwnedProcess(
    process.execPath,
    ['-e', script],
    process.env,
    tmpdir(),
    true,
    () => {}
  )
  let pid: number | undefined
  try {
    pid = (await runtime.request('child', {}, z.object({ pid: z.number() }))).pid
    await runtime.stop()
    let alive = true
    for (let retry = 0; retry < 20; retry++) {
      try {
        process.kill(pid, 0)
      } catch {
        alive = false
        break
      }
      await delay(50)
    }
    assert.equal(alive, false, 'runtime descendant must not survive stop')
  } finally {
    await runtime.stop()
    if (pid) {
      try {
        process.kill(pid)
      } catch {
        /* Already stopped. */
      }
    }
  }
})

const ollamaStatus = (manager: ProviderManager): ProviderStatus =>
  manager.statuses().find(({ id }) => id === 'ollama')!

test('Ollama discovery validates HTTP models, does not invent efforts, and leaves an external server running', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-ollama-'))
  let invalid = false
  let hanging = false
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    if (hanging) return
    if (invalid) return void response.end(JSON.stringify({ models: 'secret-api-key' }))
    const replies = {
      '/api/version': { version: 'future-version' },
      '/api/tags': { models: [{ name: 'dynamic-model' }, { name: 'embedding-model' }] },
      '/v1/models': { data: [{ id: 'dynamic-model' }] }
    }
    if (request.url === '/api/show') {
      const chunks: Buffer[] = []
      request.on('data', (chunk) => chunks.push(chunk))
      request.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString())
        const model = body.model
        response.end(
          JSON.stringify({
            capabilities:
              model === 'embedding-model'
                ? ['embedding']
                : ['completion', 'thinking', 'tools', 'vision'],
            model_info: {
              'dynamic.context_length': 8192,
              'general.architecture': 'dynamic',
              'general.tags': null,
              'general.thinking': true
            },
            system: 'Use dynamic tools.'
          })
        )
      })
      return
    }
    response.end(JSON.stringify(replies[request.url as keyof typeof replies]))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const store = new ProviderStore(directory, storage)
  await store.configure('ollama', { ...defaultProviderConfig('ollama'), port: address.port })
  const manager = new ProviderManager(store)
  try {
    await manager.check('ollama', false)
    let status = ollamaStatus(manager)
    assert.equal(status.available, true)
    assert.equal(status.connection, 'external')
    assert.deepEqual(status.models[0], {
      id: 'dynamic-model',
      name: 'dynamic-model',
      efforts: null,
      defaultEffort: null,
      thinking: true,
      capabilities: {
        images: true,
        fileReferences: true,
        maxContextTokens: 8192,
        configuredContextTokens: null
      }
    })
    assert.deepEqual(manager.conversationTargets(), [
      {
        providerId: 'ollama',
        modelId: 'dynamic-model',
        name: 'dynamic-model · Ollama',
        efforts: null,
        defaultEffort: null,
        capabilities: {
          images: true,
          fileReferences: true,
          maxContextTokens: 8192,
          configuredContextTokens: null
        }
      }
    ])
    providerReplySchema.parse({ statuses: manager.statuses(), error: null })
    await manager.stop('ollama')
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/api/version`)).ok, true)
    invalid = true
    await manager.check('ollama', false)
    status = ollamaStatus(manager)
    assert.equal(status.available, false)
    assert.equal(JSON.stringify(status).includes('secret-api-key'), false)
    invalid = false
    hanging = true
    const check = manager.check('ollama', false)
    await delay(20)
    await manager.stop('ollama')
    await check
    assert.equal(ollamaStatus(manager).busy, false)
    assert.equal(ollamaStatus(manager).running, false)
    await manager.shutdown()
    await assert.rejects(manager.check('ollama', true), /shutting down/)
  } finally {
    await manager.shutdown()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(directory, { recursive: true, force: true })
  }
})

test('LM Studio loads dynamic models from localhost and leaves an external server running', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-lmstudio-'))
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify(
        request.url === '/v1/models'
          ? { data: [{ id: 'local/future-model' }] }
          : {
              models: [
                {
                  key: 'local/future-model',
                  display_name: 'Future model',
                  type: 'llm',
                  capabilities: { vision: false, trained_for_tool_use: false }
                },
                { key: 'local/embedding-model', display_name: 'Embedding model', type: 'embedding' }
              ]
            }
      )
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const store = new ProviderStore(directory, storage)
  await store.configure('lmstudio', {
    ...defaultProviderConfig('lmstudio'),
    port: address.port
  })
  const manager = new ProviderManager(store)
  try {
    await manager.check('lmstudio', false)
    const status = manager.statuses().find(({ id }) => id === 'lmstudio')
    assert.ok(status)
    assert.equal(status.available, true)
    assert.equal(status.connection, 'external')
    assert.deepEqual(status.models, [
      {
        id: 'local/future-model',
        name: 'Future model',
        efforts: null,
        defaultEffort: null,
        thinking: null,
        capabilities: {
          images: false,
          fileReferences: false,
          imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
          maxContextTokens: null,
          configuredContextTokens: null
        }
      }
    ])
    assert.deepEqual(manager.conversationTargets(), [
      {
        providerId: 'lmstudio',
        modelId: 'local/future-model',
        name: 'Future model · LM Studio',
        efforts: null,
        defaultEffort: null,
        capabilities: {
          images: false,
          fileReferences: false,
          imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
          maxContextTokens: null,
          configuredContextTokens: null
        }
      }
    ])
    providerReplySchema.parse({ statuses: manager.statuses(), error: null })
    await manager.stop('lmstudio')
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/api/v1/models`)).ok, true)
  } finally {
    await manager.shutdown()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(directory, { recursive: true, force: true })
  }
})

test('discovery accepts an absolute executable and excludes unrelated environment secrets', async () => {
  assert.equal(await discoverExecutable('codex', process.execPath), process.execPath)
  assert.equal(await discoverExecutable('codex', 'codex; echo injected'), null)
  assert.equal('OPENAI_API_KEY' in providerEnvironment(), false)
  assert.equal('NODE_OPTIONS' in providerEnvironment(), false)
})

test('failed Antigravity check stops its runtime process cleanly', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-agy-check-'))
  const store = new ProviderStore(directory, storage)
  const manager = new ProviderManager(store)
  try {
    await store.configure('antigravity', {
      ...defaultProviderConfig('antigravity'),
      executable: process.execPath
    })
    await manager.check('antigravity', false)
    const status = manager.statuses().find(({ id }) => id === 'antigravity')
    assert.ok(status)
    assert.equal(status.health, 'unavailable')
    assert.equal(status.connection, 'stopped')
    assert.equal(status.running, false)
  } finally {
    await manager.shutdown()
    await rm(directory, { recursive: true, force: true })
  }
})
