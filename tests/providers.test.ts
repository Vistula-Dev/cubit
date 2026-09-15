import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import test from 'node:test'
import { z } from 'zod'
import {
  defaultProviderConfig,
  providerRequestSchema,
  providerReplySchema
} from '../src/shared/providers.ts'
import { allowanceSchema, modelsPageSchema } from '../src/main/providers/protocol.ts'
import type { ExecutionProposalRunSnapshot } from '../src/shared/agentRuns.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { ProviderStore } from '../src/main/providers/ProviderStore.ts'
import { ProviderManager } from '../src/main/providers/ProviderManager.ts'
import { discoverExecutable, providerEnvironment } from '../src/main/providers/discovery.ts'

const execFileAsync = promisify(execFile)

const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value.split('').reverse().join('')),
  decryptString: (value: Buffer) => value.toString().split('').reverse().join('')
}

test('IPC rejects arbitrary commands and secret fields; catalogs are dynamic; missing usage is not zero', () => {
  assert.equal(
    providerRequestSchema.safeParse({ action: 'exec', command: 'whoami' }).success,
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

test('run startup reports a safe directory error', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-run-'))
  const manager = new ProviderManager(new ProviderStore(directory, storage))
  try {
    await assert.rejects(
      manager.startRun(
        {
          action: 'start',
          runId: crypto.randomUUID(),
          provider: 'ollama',
          model: 'model',
          cwd: join(directory, 'missing'),
          sandbox: 'read-only',
          approvalPolicy: 'never',
          prompt: 'task'
        },
        () => {}
      ),
      /Choose an existing absolute project directory\./
    )
  } finally {
    await manager.shutdown()
    await rm(directory, { recursive: true, force: true })
  }
})

test('provider settings persist independently; credentials are encrypted and redacted, insecure storage fails closed', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-store-'))
  try {
    const store = new ProviderStore(directory, storage)
    await store.load()
    await Promise.all([
      store.configure('codex', { ...defaultProviderConfig('codex'), enabled: false }),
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
    const legacy = JSON.parse(await readFile(join(directory, 'providers.json'), 'utf8'))
    delete legacy.lmstudio
    await writeFile(join(directory, 'providers.json'), JSON.stringify(legacy))
    const migrated = new ProviderStore(directory, storage)
    await migrated.load()
    assert.equal(migrated.config('lmstudio').port, 1234)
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
    join(tmpdir(), 'missing-ai-agile-executable'),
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

test('Ollama discovery validates HTTP models, does not invent efforts, and leaves an external server running', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-ollama-'))
  let invalid = false
  let hanging = false
  let summaryRequest: Record<string, unknown> | undefined
  let proposalRequest: Record<string, unknown> | undefined
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    if (hanging) return
    if (invalid) return void response.end(JSON.stringify({ models: 'secret-api-key' }))
    const replies = {
      '/api/version': { version: 'future-version' },
      '/api/tags': { models: [{ name: 'dynamic-model' }, { name: 'embedding-model' }] }
    }
    if (request.url === '/api/show' || request.url === '/api/chat') {
      const chunks: Buffer[] = []
      request.on('data', (chunk) => chunks.push(chunk))
      request.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString())
        if (request.url === '/api/chat') {
          const executionProposal = Boolean(body.format?.properties?.difficulty)
          if (executionProposal) proposalRequest = body
          else summaryRequest = body
          response.end(
            JSON.stringify({
              message: {
                content: executionProposal
                  ? JSON.stringify({
                      assessmentFit: 'grounded',
                      difficulty: 'easy',
                      modelCategory: 'fast',
                      reasoningEffort: 'low',
                      rationale: 'The repository is small and the requested change is focused.',
                      uncertainty: 'low',
                      missingContext: '',
                      executionLimits: { wallClockMinutes: 20 }
                    })
                  : '{"summary":"A factual Ollama repository summary."}'
              },
              done: true
            })
          )
          return
        }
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
    await execFileAsync('git', ['init', directory])
    await writeFile(
      join(directory, 'README.md'),
      '# Evidence project\nA repository used for tests.'
    )
    await execFileAsync('git', ['-C', directory, 'add', 'README.md'])
    await manager.check('ollama', false)
    let status = manager.statuses()[1]
    assert.equal(status.available, true)
    assert.equal(status.connection, 'external')
    assert.deepEqual(status.models[0], {
      id: 'dynamic-model',
      name: 'dynamic-model',
      efforts: null,
      defaultEffort: null,
      thinking: true
    })
    const catalog = await (
      manager as unknown as { ollamaCatalog: (model: string) => Promise<string> }
    ).ollamaCatalog('dynamic-model')
    assert.deepEqual(JSON.parse(await readFile(catalog, 'utf8')).models[0], {
      base_instructions: 'Use dynamic tools.',
      context_window: 8192,
      default_verbosity: 'low',
      display_name: 'dynamic-model',
      experimental_supported_tools: ['shell'],
      input_modalities: ['text', 'image'],
      priority: 0,
      shell_type: 'default',
      slug: 'dynamic-model',
      support_verbosity: true,
      supported_in_api: true,
      supported_reasoning_levels: [],
      supports_parallel_tool_calls: false,
      supports_reasoning_summaries: false,
      truncation_policy: { limit: 10000, mode: 'bytes' },
      visibility: 'list'
    })
    const runId = crypto.randomUUID()
    const events: Array<{ type: string; output?: string }> = []
    await manager.startRun(
      {
        action: 'start',
        runId,
        provider: 'ollama',
        model: 'dynamic-model',
        cwd: directory,
        sandbox: 'read-only',
        approvalPolicy: 'never',
        prompt: 'Summarize this repository.',
        outputFormat: 'repository-summary'
      },
      (event) => events.push(event)
    )
    for (let attempt = 0; attempt < 100 && events.at(-1)?.type !== 'completed'; attempt++)
      await delay(10)
    assert.equal(events.at(-1)?.output, 'A factual Ollama repository summary.')
    assert.equal(summaryRequest?.model, 'dynamic-model')
    assert.equal(summaryRequest?.stream, false)
    assert.equal(JSON.stringify(summaryRequest).includes('Evidence project'), true)
    assert.equal(JSON.stringify(summaryRequest).includes('providers.json'), false)
    const proposalEvents: ExecutionProposalRunSnapshot[] = []
    const unsubscribe = manager.onAgentRun((snapshot) => proposalEvents.push(snapshot))
    await manager.startExecutionProposal({
      action: 'startExecutionProposal',
      runId: crypto.randomUUID(),
      workItemId: crypto.randomUUID(),
      workItemName: 'Add a focused feature',
      workItemDescription: 'Estimate the implementation effort.',
      provider: 'ollama',
      model: 'dynamic-model',
      cwd: directory
    })
    for (let attempt = 0; attempt < 100 && proposalEvents.at(-1)?.status !== 'completed'; attempt++)
      await delay(10)
    unsubscribe()
    assert.equal(proposalEvents[0]?.status, 'running')
    assert.equal(proposalEvents.at(-1)?.status, 'completed')
    assert.equal(
      proposalEvents.at(-1)?.status === 'completed' && proposalEvents.at(-1)?.result.difficulty,
      'easy'
    )
    assert.equal(JSON.stringify(proposalRequest).includes('Add a focused feature'), true)
    assert.equal(JSON.stringify(proposalRequest).includes('Evidence project'), true)
    providerReplySchema.parse({ statuses: manager.statuses(), error: null })
    await manager.stop('ollama')
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/api/version`)).ok, true)
    invalid = true
    await manager.check('ollama', false)
    status = manager.statuses()[1]
    assert.equal(status.available, false)
    assert.equal(JSON.stringify(status).includes('secret-api-key'), false)
    invalid = false
    hanging = true
    const check = manager.check('ollama', false)
    await delay(20)
    await manager.stop('ollama')
    await check
    assert.equal(manager.statuses()[1].busy, false)
    assert.equal(manager.statuses()[1].running, false)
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
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-lmstudio-'))
  let summaryRequest: Record<string, unknown> | undefined
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/v1/chat/completions') {
      const chunks: Buffer[] = []
      request.on('data', (chunk) => chunks.push(chunk))
      request.on('end', () => {
        summaryRequest = JSON.parse(Buffer.concat(chunks).toString())
        response.end(
          JSON.stringify({ choices: [{ message: { content: 'A factual LM Studio summary.' } }] })
        )
      })
      return
    }
    response.end(
      JSON.stringify({
        models: [
          { key: 'local/future-model', display_name: 'Future model', type: 'llm' },
          { key: 'local/embedding-model', display_name: 'Embedding model', type: 'embedding' }
        ]
      })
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
    await execFileAsync('git', ['init', directory])
    await writeFile(join(directory, 'README.md'), '# LM evidence project')
    await execFileAsync('git', ['-C', directory, 'add', 'README.md'])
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
        thinking: null
      }
    ])
    const events: Array<{ type: string; output?: string }> = []
    await manager.startRun(
      {
        action: 'start',
        runId: crypto.randomUUID(),
        provider: 'lmstudio',
        model: 'local/future-model',
        cwd: directory,
        sandbox: 'read-only',
        approvalPolicy: 'never',
        prompt: 'Summarize this repository.',
        outputFormat: 'repository-summary'
      },
      (event) => events.push(event)
    )
    for (let attempt = 0; attempt < 100 && events.at(-1)?.type !== 'completed'; attempt++)
      await delay(10)
    assert.equal(events.at(-1)?.output, 'A factual LM Studio summary.')
    assert.equal(summaryRequest?.model, 'local/future-model')
    assert.equal(JSON.stringify(summaryRequest).includes('LM evidence project'), true)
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
