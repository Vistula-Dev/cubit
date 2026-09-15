import { mkdir, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import type {
  ExecutionProposalRunRequest,
  ExecutionProposalRunSnapshot
} from '../../shared/agentRuns.ts'
import type { ExecutionProposal } from '../../shared/executionProposal.ts'
import {
  providerIds,
  type ProviderConfig,
  type ProviderId,
  type ProviderStatus
} from '../../shared/providers.ts'
import type { RunEvent, RunStartRequest } from '../../shared/runs.ts'
import { AgentRunManager } from '../agents/AgentRunManager.ts'
import {
  buildExecutionProposalMessages,
  finalizeExecutionProposal,
  generatedExecutionProposalSchema
} from '../agents/executionProposalPrompt.ts'
import { repositoryEvidence } from '../repository/repositoryEvidence.ts'
import { CodexRun } from './CodexRun.ts'
import { discoverExecutable, expandPath, providerEnvironment } from './discovery.ts'
import { OwnedProcess } from './OwnedProcess.ts'
import { ProviderStore } from './ProviderStore.ts'
import { RepositorySummaryRun } from './RepositorySummaryRun.ts'
import {
  accountSchema,
  allowanceSchema,
  initializeSchema,
  lmStudioChatSchema,
  lmStudioModelsSchema,
  modelsPageSchema,
  ollamaChatSchema,
  ollamaModelsSchema,
  ollamaShowSchema,
  ollamaVersionSchema
} from './protocol.ts'

interface Runtime {
  status: Omit<
    ProviderStatus,
    'config' | 'running' | 'busy' | 'available' | 'hasCredential' | 'secureStorage'
  >
  process?: OwnedProcess
  controller?: AbortController
  operation?: Promise<void>
  codexProfile?: string
}

interface StartingRun {
  id: string
  workItemId?: string
  done: Promise<void>
}

function runtime(id: ProviderId): Runtime {
  return {
    status: {
      id,
      executable: null,
      health: 'unchecked',
      connection: 'stopped',
      version: null,
      authenticated: null,
      models: [],
      allowance: null,
      allowanceFailure: null,
      lastFailure: null,
      checkedAt: null
    }
  }
}

export class ProviderManager {
  private agentRuns = new AgentRunManager<ExecutionProposal>()
  private runtimes = Object.fromEntries(providerIds.map((id) => [id, runtime(id)])) as Record<
    ProviderId,
    Runtime
  >
  private store: ProviderStore
  private shuttingDown = false
  private run: CodexRun | RepositorySummaryRun | undefined
  private startingRun: StartingRun | undefined
  private agentRunProvider: ProviderId | undefined
  private ollamaCatalogs = new Map<string, string>()

  constructor(store: ProviderStore) {
    this.store = store
  }

  statuses(): ProviderStatus[] {
    return this.store.redact(
      providerIds.map((id) => {
        const runtime = this.runtimes[id]
        const config = this.store.config(id)
        return {
          ...runtime.status,
          config,
          health: config.enabled ? runtime.status.health : 'disabled',
          running: (runtime.process?.running ?? false) || runtime.status.connection !== 'stopped',
          busy: !!runtime.operation,
          available: config.enabled && runtime.status.health === 'healthy',
          hasCredential: id === 'codex' && this.store.hasCredential,
          secureStorage: this.store.secure
        }
      })
    )
  }

  private failure(runtime: Runtime, message: string): void {
    runtime.status.lastFailure = { message, at: new Date().toISOString() }
  }

  async configure(id: ProviderId, config: ProviderConfig): Promise<void> {
    const runtime = this.runtimes[id]
    if (this.shuttingDown || runtime.operation)
      throw new Error('Provider is busy. Stop it before changing settings.')
    if (
      id === 'codex' &&
      config.home &&
      (!isAbsolute(expandPath(config.home)) || !(await stat(expandPath(config.home))).isDirectory())
    )
      throw new Error('Choose an existing absolute Codex home directory.')
    if (config.executable && !(await discoverExecutable(id, config.executable)))
      throw new Error(
        'Executable was not found. Choose a native executable or the Codex npm launcher.'
      )
    const model = runtime.status.models.find((model) => model.id === config.model)
    if (config.model && !model && config.model !== this.store.config(id).model)
      throw new Error('Refresh models before selecting one.')
    if (
      config.effort &&
      !model?.efforts?.includes(config.effort) &&
      (config.effort !== this.store.config(id).effort ||
        config.model !== this.store.config(id).model)
    )
      throw new Error('Choose a reasoning effort supported by the selected model.')
    const previous = this.store.config(id)
    const reconnect =
      config.enabled !== previous.enabled ||
      config.executable !== previous.executable ||
      config.home !== previous.home ||
      config.port !== previous.port
    if (reconnect) await this.stop(id)
    await this.store.configure(id, config)
    if (reconnect) runtime.status.models = []
    await this.discover(id)
  }

  async startRun(selection: RunStartRequest, emit: (event: RunEvent) => void): Promise<void> {
    if (this.shuttingDown) throw new Error('Application is shutting down.')
    if (this.run || this.startingRun || this.agentRuns.hasActiveRun)
      throw new Error('A Run is already active.')
    let started!: () => void
    const done = new Promise<void>((resolve) => {
      started = resolve
    })
    this.startingRun = { id: selection.runId, done }
    try {
      const model = await this.localModel(selection)
      if (selection.outputFormat === 'repository-summary') {
        const run = new RepositorySummaryRun(
          selection,
          emit,
          (signal) => this.repositorySummary(selection, signal),
          () => {
            if (this.run === run) this.run = undefined
          }
        )
        this.run = run
        run.start()
        return
      }
      await this.discover('codex')
      const process = await this.codexProcess(
        this.runtimes.codex,
        selection.provider,
        selection.model
      )
      const run = new CodexRun(
        process,
        selection,
        emit,
        () => {
          if (this.run === run) this.run = undefined
        },
        model.thinking
      )
      this.run = run
      try {
        await run.start()
      } catch (error) {
        run.dispose()
        if (this.run === run) this.run = undefined
        throw error
      }
    } finally {
      this.startingRun = undefined
      started()
    }
  }

  async cancelRun(runId: string): Promise<void> {
    const starting = this.startingRun
    if (starting?.id === runId) await starting.done
    if (!this.run || this.run.id !== runId) return
    await this.run.cancel()
  }

  agentRunSnapshots(): ExecutionProposalRunSnapshot[] {
    return this.agentRuns.snapshots()
  }

  onAgentRun(listener: (snapshot: ExecutionProposalRunSnapshot) => void): () => void {
    return this.agentRuns.subscribe(listener)
  }

  async startExecutionProposal(selection: ExecutionProposalRunRequest): Promise<void> {
    if (this.shuttingDown) throw new Error('Application is shutting down.')
    if (this.run || this.startingRun || this.agentRuns.hasActiveRun)
      throw new Error('An Agent Run is already active.')
    let started!: () => void
    const done = new Promise<void>((resolve) => {
      started = resolve
    })
    this.startingRun = { id: selection.runId, workItemId: selection.workItemId, done }
    try {
      await this.localModel(selection)
      this.agentRunProvider = selection.provider
      const run = this.agentRuns.start(
        selection.runId,
        selection.workItemId,
        (signal) => this.executionProposal(selection, signal),
        'Execution proposal generation failed.'
      )
      void run.done.then(() => {
        if (this.agentRunProvider === selection.provider) this.agentRunProvider = undefined
      })
    } finally {
      this.startingRun = undefined
      started()
    }
  }

  async cancelAgentRun(runId: string): Promise<void> {
    const starting = this.startingRun
    if (starting?.id === runId) await starting.done
    this.agentRuns.cancel(runId)
  }

  async discardAgentRuns(workItemId: string): Promise<void> {
    const starting = this.startingRun
    if (starting?.workItemId === workItemId) await starting.done
    this.agentRuns.discard(workItemId)
  }

  async discover(id: ProviderId): Promise<void> {
    const runtime = this.runtimes[id]
    runtime.status.executable = await discoverExecutable(id, this.store.config(id).executable)
    if (!runtime.status.executable) {
      runtime.status.health = 'unavailable'
      this.failure(runtime, 'Executable not found. Install the provider or select its executable.')
    } else if (runtime.status.health === 'unavailable') runtime.status.health = 'unchecked'
  }

  async check(id: ProviderId, start: boolean): Promise<void> {
    const runtime = this.runtimes[id]
    if (this.shuttingDown) throw new Error('Application is shutting down.')
    if (runtime.operation) return runtime.operation
    if (!this.store.config(id).enabled) return
    runtime.controller = new AbortController()
    const signal = runtime.controller.signal
    const operation = (async () => {
      try {
        await this.discover(id)
        signal.throwIfAborted()
        if (id === 'codex') await this.codex(runtime, signal)
        else if (id === 'ollama') await this.ollama(runtime, signal, start)
        else await this.lmStudio(runtime, signal, start)
        signal.throwIfAborted()
        runtime.status.health = 'healthy'
      } catch (error) {
        if (!signal.aborted) {
          runtime.status.health = 'unavailable'
          runtime.status.allowance = null
          // All messages created here or in OwnedProcess are fixed, never provider output.
          this.failure(
            runtime,
            error instanceof Error && error.name === 'Error'
              ? error.message
              : 'Provider check failed. Verify its executable and local configuration.'
          )
          const child = runtime.process
          runtime.process = undefined
          await child?.stop()
          runtime.status.connection = 'stopped'
        }
      } finally {
        runtime.status.checkedAt = new Date().toISOString()
      }
    })()
    runtime.operation = operation
    try {
      await operation
    } finally {
      runtime.operation = undefined
      runtime.controller = undefined
    }
  }

  private launch(
    id: ProviderId,
    runtime: Runtime,
    args: string[],
    env: NodeJS.ProcessEnv
  ): OwnedProcess {
    if (!runtime.status.executable)
      throw new Error('Executable not found. Install the provider or select its executable.')
    const child = new OwnedProcess(
      runtime.status.executable,
      args,
      env,
      homedir(),
      id === 'codex',
      () => {
        if (runtime.process !== child) return
        runtime.status.connection = 'stopped'
        if (id === 'codex' && this.run instanceof CodexRun) this.run.processStopped()
        if (!runtime.controller?.signal.aborted && !this.shuttingDown) {
          runtime.status.health = 'unavailable'
          this.failure(runtime, 'Provider process exited. Refresh to reconnect.')
        }
      }
    )
    runtime.process = child
    runtime.status.connection = 'owned'
    return child
  }

  private async codex(runtime: Runtime, signal: AbortSignal): Promise<void> {
    const child = await this.codexProcess(runtime)
    signal.throwIfAborted()
    const account = await child.request('account/read', {}, accountSchema)
    runtime.status.authenticated = !!account.account || !account.requiresOpenaiAuth
    if (!runtime.status.authenticated)
      throw new Error(
        'Codex is not signed in. Run codex login for this Codex home, then refresh, or import an API key.'
      )
    const models: ProviderStatus['models'] = []
    const cursors = new Set<string>()
    let cursor: string | null | undefined
    do {
      signal.throwIfAborted()
      const page = await child.request(
        'model/list',
        { limit: 100, ...(cursor ? { cursor } : {}) },
        modelsPageSchema
      )
      models.push(
        ...page.data.map((model) => ({
          id: model.model,
          name: model.displayName,
          efforts: model.supportedReasoningEfforts.map((effort) => effort.reasoningEffort),
          defaultEffort: model.defaultReasoningEffort ?? null,
          thinking: null
        }))
      )
      cursor = page.nextCursor
      if (models.length > 10000 || (cursor && cursors.has(cursor)))
        throw new Error('Provider model pagination exceeded its limit.')
      if (cursor) cursors.add(cursor)
    } while (cursor)
    runtime.status.models = [...new Map(models.map((model) => [model.id, model])).values()]
    runtime.status.allowance = null
    runtime.status.allowanceFailure = null
    try {
      runtime.status.allowance = await child.request(
        'account/rateLimits/read',
        {},
        allowanceSchema,
        5000
      )
    } catch {
      runtime.status.allowanceFailure =
        'Allowance information is unavailable for this account or provider version.'
    }
  }

  private async codexProcess(
    runtime: Runtime,
    localProvider?: Exclude<ProviderId, 'codex'>,
    model?: string
  ): Promise<OwnedProcess> {
    const profile = localProvider === 'ollama' ? 'ollama-launch' : undefined
    const catalog =
      localProvider === 'ollama' && model ? await this.ollamaCatalog(model) : undefined
    const profileKey = catalog ? `${profile}:${model}` : profile
    if (runtime.process?.running && runtime.codexProfile === profileKey) return runtime.process
    if (runtime.process) {
      const previous = runtime.process
      runtime.process = undefined
      await previous.stop()
    }
    const config = this.store.config('codex')
    const credential = this.store.credential()
    const args = [
      'app-server',
      ...(catalog
        ? [
            '-c',
            'model_provider="ollama-launch"',
            '-c',
            `model_catalog_json=${JSON.stringify(catalog)}`,
            '-c',
            'model_providers.ollama-launch.name="Ollama"',
            '-c',
            `model_providers.ollama-launch.base_url="http://127.0.0.1:${this.store.config('ollama').port}/v1/"`,
            '-c',
            'model_providers.ollama-launch.wire_api="responses"'
          ]
        : []),
      '--listen',
      'stdio://'
    ]
    // An imported API key is never written into Codex's own auth.json.
    if (credential) args.push('-c', 'cli_auth_credentials_store="ephemeral"')
    const child = this.launch('codex', runtime, args, {
      ...providerEnvironment(),
      ...(config.home ? { CODEX_HOME: expandPath(config.home) } : {})
    })
    runtime.codexProfile = profileKey
    const initialized = await child.request(
      'initialize',
      { clientInfo: { name: 'ai_agile', title: 'AI Agile', version: '1.0.0' } },
      initializeSchema
    )
    runtime.status.version = initialized.userAgent.match(/\/([^\s]+)/)?.[1]?.slice(0, 200) ?? null
    child.initialized()
    if (credential)
      await child.request(
        'account/login/start',
        { type: 'apiKey', apiKey: credential },
        z.object({ type: z.literal('apiKey') })
      )
    return child
  }

  private async fetch<T>(
    port: number,
    endpoint: string,
    schema: z.ZodType<T>,
    signal: AbortSignal,
    body?: object,
    timeout = 5000
  ): Promise<T> {
    try {
      const path = endpoint.startsWith('/') ? endpoint : `/api/${endpoint}`
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
        redirect: 'error',
        ...(body
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            }
          : {})
      })
      if (!response.ok || !response.body) throw new Error()
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > 4 * 1024 * 1024) throw new Error()
          chunks.push(value)
        }
      } finally {
        await reader.cancel()
      }
      return schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } catch {
      throw new Error('Provider did not return a valid local response. Check its port and version.')
    }
  }

  private async localModel(selection: {
    cwd: string
    provider: Exclude<ProviderId, 'codex'>
    model: string
  }): Promise<ProviderStatus['models'][number]> {
    if (
      !isAbsolute(selection.cwd) ||
      !(await stat(selection.cwd).then(
        (details) => details.isDirectory(),
        () => false
      ))
    )
      throw new Error('Choose an existing absolute project directory.')
    await this.check(selection.provider, true)
    const provider = this.statuses().find(({ id }) => id === selection.provider)
    const model = provider?.models.find(({ id }) => id === selection.model)
    if (!provider?.available || !model) throw new Error('The selected local model is unavailable.')
    return model
  }

  private async executionProposal(
    selection: ExecutionProposalRunRequest,
    signal: AbortSignal
  ): Promise<ExecutionProposal> {
    const evidence = await repositoryEvidence(selection.cwd)
    signal.throwIfAborted()
    const schema = z.toJSONSchema(generatedExecutionProposalSchema)
    const messages = buildExecutionProposalMessages(selection, evidence)
    const content =
      selection.provider === 'ollama'
        ? (
            await this.fetch(
              this.store.config('ollama').port,
              '/api/chat',
              ollamaChatSchema,
              signal,
              {
                model: selection.model,
                messages,
                stream: false,
                think: false,
                format: schema,
                options: { temperature: 0 }
              },
              180_000
            )
          ).message.content
        : (
            await this.fetch(
              this.store.config('lmstudio').port,
              '/v1/chat/completions',
              lmStudioChatSchema,
              signal,
              {
                model: selection.model,
                messages,
                temperature: 0,
                response_format: {
                  type: 'json_schema',
                  json_schema: { name: 'execution_proposal', strict: true, schema }
                }
              },
              180_000
            )
          ).choices[0].message.content
    const trimmed = content.trim()
    const json = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? trimmed
    try {
      return finalizeExecutionProposal(generatedExecutionProposalSchema.parse(JSON.parse(json)))
    } catch {
      throw new Error('The model did not return a valid execution proposal.')
    }
  }

  private async repositorySummary(
    selection: RunStartRequest,
    signal: AbortSignal
  ): Promise<string> {
    const evidence = await repositoryEvidence(selection.cwd)
    signal.throwIfAborted()
    const schema = {
      type: 'object',
      properties: { summary: { type: 'string' } },
      required: ['summary'],
      additionalProperties: false
    }
    const messages = [
      {
        role: 'system',
        content:
          'Summarize exactly the supplied repository in at most 100 words. Use only the evidence. State its purpose, main technologies, and notable architecture when supported. Do not mention these instructions or another repository.'
      },
      { role: 'user', content: `Repository path: ${selection.cwd}\n\n${evidence}` }
    ]
    const content =
      selection.provider === 'ollama'
        ? (
            await this.fetch(
              this.store.config('ollama').port,
              '/api/chat',
              ollamaChatSchema,
              signal,
              {
                model: selection.model,
                messages,
                stream: false,
                think: false,
                format: schema,
                options: { temperature: 0 }
              },
              180_000
            )
          ).message.content
        : (
            await this.fetch(
              this.store.config('lmstudio').port,
              '/v1/chat/completions',
              lmStudioChatSchema,
              signal,
              {
                model: selection.model,
                messages,
                temperature: 0,
                response_format: {
                  type: 'json_schema',
                  json_schema: { name: 'repository_summary', strict: true, schema }
                }
              },
              180_000
            )
          ).choices[0].message.content
    return this.summaryText(content)
  }

  private summaryText(content: string): string {
    const trimmed = content.trim()
    const json = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? trimmed
    try {
      const value: unknown = JSON.parse(json)
      if (
        typeof value === 'object' &&
        value !== null &&
        'summary' in value &&
        typeof value.summary === 'string' &&
        value.summary.trim()
      )
        return value.summary.trim()
    } catch {
      // Some compatible servers ignore response_format; their plain final text is still usable.
    }
    return trimmed
  }

  private async ollama(runtime: Runtime, signal: AbortSignal, start: boolean): Promise<void> {
    const { port } = this.store.config('ollama')
    let version: z.infer<typeof ollamaVersionSchema>
    try {
      version = await this.fetch(port, 'version', ollamaVersionSchema, signal)
    } catch {
      signal.throwIfAborted()
      if (!start)
        throw new Error(
          'Ollama is not responding. Start its local server or check the configured port.'
        )
      if (!runtime.process?.running)
        this.launch('ollama', runtime, ['serve'], {
          ...providerEnvironment(),
          OLLAMA_HOST: `127.0.0.1:${port}`,
          OLLAMA_NO_CLOUD: '1'
        })
      const deadline = Date.now() + 15000
      for (;;) {
        signal.throwIfAborted()
        if (!runtime.process?.running)
          throw new Error('Ollama exited during startup. Check that its port is free.')
        try {
          version = await this.fetch(port, 'version', ollamaVersionSchema, signal)
          break
        } catch {
          if (Date.now() >= deadline)
            throw new Error('Ollama startup timed out. Check that its port is free.')
        }
        await delay(250, undefined, { signal })
      }
    }
    runtime.status.version = version.version
    runtime.status.connection = runtime.process?.running ? 'owned' : 'external'
    const result = await this.fetch(port, 'tags', ollamaModelsSchema, signal)
    const models: ProviderStatus['models'] = []
    for (const model of result.models) {
      signal.throwIfAborted()
      const details = await this.fetch(port, 'show', ollamaShowSchema, signal, {
        model: model.name
      })
      if (details.capabilities && !details.capabilities.includes('completion')) continue
      // Ollama exposes thinking capability, but no catalog of supported effort levels.
      models.push({
        id: model.name,
        name: model.name,
        efforts: null,
        defaultEffort: null,
        thinking: details.capabilities ? details.capabilities.includes('thinking') : null
      })
    }
    runtime.status.models = models
    runtime.status.allowance = null
    runtime.status.allowanceFailure = 'Local Ollama does not expose an account allowance.'
  }

  private async ollamaCatalog(model: string): Promise<string> {
    const cached = this.ollamaCatalogs.get(model)
    if (cached) return cached
    const { port } = this.store.config('ollama')
    const details = await this.fetch(port, 'show', ollamaShowSchema, new AbortController().signal, {
      model
    })
    const context = Object.entries(details.model_info ?? {}).find(([key]) =>
      key.endsWith('.context_length')
    )?.[1]
    const contextWindow =
      typeof context === 'number' && Number.isSafeInteger(context) && context >= 1024
        ? context
        : 16_384
    const capabilities = new Set(details.capabilities ?? [])
    const directory = join(tmpdir(), 'ai-agile')
    const file = join(directory, `ollama-${Buffer.from(model).toString('hex')}.json`)
    await mkdir(directory, { recursive: true })
    await writeFile(
      file,
      JSON.stringify({
        models: [
          {
            base_instructions: details.system ?? '',
            context_window: contextWindow,
            default_verbosity: 'low',
            display_name: model,
            experimental_supported_tools: capabilities.has('tools') ? ['shell'] : [],
            input_modalities: capabilities.has('vision') ? ['text', 'image'] : ['text'],
            priority: 0,
            shell_type: 'default',
            slug: model,
            support_verbosity: true,
            supported_in_api: true,
            supported_reasoning_levels: [],
            supports_parallel_tool_calls: false,
            supports_reasoning_summaries: false,
            truncation_policy: { limit: 10_000, mode: 'bytes' },
            visibility: 'list'
          }
        ]
      })
    )
    this.ollamaCatalogs.set(model, file)
    return file
  }

  private async command(runtime: Runtime, args: string[], signal: AbortSignal): Promise<void> {
    if (!runtime.status.executable)
      throw new Error('Executable not found. Install the provider or select its executable.')
    const child = new OwnedProcess(
      runtime.status.executable,
      args,
      providerEnvironment(),
      homedir(),
      false,
      () => {}
    )
    const cancel = (): void => void child.stop()
    signal.addEventListener('abort', cancel, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        child.wait(),
        new Promise<void>((_, reject) => {
          timer = setTimeout(() => reject(new Error('LM Studio command timed out.')), 15000)
        })
      ])
      signal.throwIfAborted()
    } catch {
      await child.stop()
      signal.throwIfAborted()
      throw new Error('LM Studio command failed. Check the selected lms executable.')
    } finally {
      if (timer) clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
  }

  private async lmStudio(runtime: Runtime, signal: AbortSignal, start: boolean): Promise<void> {
    const { port } = this.store.config('lmstudio')
    let result: z.infer<typeof lmStudioModelsSchema>
    try {
      result = await this.fetch(port, '/api/v1/models', lmStudioModelsSchema, signal)
      runtime.status.connection = 'external'
    } catch {
      signal.throwIfAborted()
      if (!start)
        throw new Error(
          'LM Studio is not responding. Start its local server or check the configured port.'
        )
      await this.command(
        runtime,
        ['server', 'start', '--port', String(port), '--bind', '127.0.0.1'],
        signal
      )
      const deadline = Date.now() + 15000
      for (;;) {
        signal.throwIfAborted()
        try {
          result = await this.fetch(port, '/api/v1/models', lmStudioModelsSchema, signal)
          break
        } catch {
          if (Date.now() >= deadline)
            throw new Error('LM Studio startup timed out. Check that its port is free.')
        }
        await delay(250, undefined, { signal })
      }
      runtime.status.connection = 'owned'
    }
    runtime.status.version = null
    runtime.status.authenticated = null
    runtime.status.models = result.models
      .filter((model) => model.type === 'llm')
      .map((model) => ({
        id: model.key,
        name: model.display_name,
        efforts: null,
        defaultEffort: null,
        thinking: null
      }))
    runtime.status.allowance = null
    runtime.status.allowanceFailure = 'Local LM Studio does not expose an account allowance.'
  }

  async stop(id: ProviderId): Promise<void> {
    const runtime = this.runtimes[id]
    if (this.agentRunProvider === id) this.agentRuns.cancelActive()
    if (
      this.run &&
      ((id === 'codex' && this.run instanceof CodexRun) ||
        (this.run instanceof RepositorySummaryRun && this.run.provider === id))
    ) {
      const run = this.run
      this.run = undefined
      await run.cancel()
      run.dispose()
    }
    runtime.controller?.abort()
    const child = runtime.process
    runtime.process = undefined
    runtime.codexProfile = undefined
    await child?.stop()
    await runtime.operation
    const stopLmStudio = id === 'lmstudio' && runtime.status.connection === 'owned'
    runtime.status.connection = 'stopped'
    if (stopLmStudio)
      await this.command(runtime, ['server', 'stop'], new AbortController().signal).catch(() =>
        this.failure(runtime, 'LM Studio server could not be stopped. Run lms server stop.')
      )
    runtime.status.health = 'unchecked'
    runtime.status.allowance = null
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true
    this.agentRuns.cancelActive()
    await this.stopAll()
  }

  async stopAll(): Promise<void> {
    await Promise.all(providerIds.map((id) => this.stop(id)))
  }
}
