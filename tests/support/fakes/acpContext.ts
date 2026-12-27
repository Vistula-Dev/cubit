import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

export interface AcpContractConfig {
  version?: string | null
  initialModel?: string
  announceOnNew?: string[]
  announceOnResume?: string[]
  revokeCommandsAfterTurn?: boolean
  usageOnResume?: { used?: number; size?: number }
  usageOnTurn?: { used?: number; size?: number }
  emitForeignBeforeReply?: boolean
  emitLateAfterClose?: boolean
  emitLateForClosedOnNew?: string
  emitModelSwitchOnTurn?: string
  failModelSwitch?: boolean
  useLoadFallback?: boolean
  refusePrompt?: boolean
  exitOnPrompt?: boolean
  promptLogPath?: string
  turnUsageMeta?: boolean
}

const config: AcpContractConfig = JSON.parse(process.env.ACP_CONTRACT_CONFIG ?? '{}')
let currentModel = config.initialModel ?? 'model-a'
let sessionCounter = 0
let lastSessionId = 's1'

const write = (value: object): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...value })}\n`)
}

const update = (sessionId: string, payload: object): void =>
  write({ method: 'session/update', params: { sessionId, update: payload } })

const configOptions = (): object[] => [
  {
    id: 'model',
    category: 'model',
    type: 'select',
    currentValue: currentModel,
    options: [
      { value: 'model-a', name: 'Model A' },
      { value: 'model-b', name: 'Model B' }
    ]
  }
]

const logPrompt = (sessionId: string, text: string): void => {
  if (!config.promptLogPath) return
  appendFileSync(config.promptLogPath, `${JSON.stringify({ sessionId, text })}\n`)
}

const emitCommands = (sessionId: string, names: string[] | undefined): void => {
  if (!names) return
  update(sessionId, {
    sessionUpdate: 'available_commands_update',
    availableCommands: names.map((name) => ({ name, description: `Run ${name}` }))
  })
}

const handleResumeOrLoad = (
  sessionId: string,
  includeSessionId: boolean,
  answer: (result: object) => void
): void => {
  if (config.usageOnResume) {
    update(sessionId, { sessionUpdate: 'usage_update', ...config.usageOnResume })
  }
  emitCommands(sessionId, config.announceOnResume)
  answer({
    ...(includeSessionId ? { sessionId } : {}),
    configOptions: configOptions()
  })
}

// Guard so importing `AcpContractConfig` from tests does not start a readline loop.
if (process.env.ACP_CONTRACT_CONFIG !== undefined) {
  createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params } = JSON.parse(line) as {
      id?: number | string
      method: string
      params?: Record<string, unknown>
    }
    const answer = (result: object): void => {
      if (id !== undefined) write({ id, result })
    }
    const fail = (code: number, message: string): void => {
      if (id !== undefined) write({ id, error: { code, message } })
    }

    if (method === 'initialize') {
      const agentInfo =
        config.version === null ? {} : { name: 'fake-acp', version: config.version ?? '1.19.6' }
      return answer({
        protocolVersion: 2,
        agentInfo,
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: { resume: {} },
          ...(config.turnUsageMeta
            ? { _meta: { antigravity: { systemPrompt: { append: true }, turnUsage: true } } }
            : {})
        }
      })
    }

    if (method === 'authenticate') return answer({})

    if (method === 'session/new') {
      const sessionId = `s${++sessionCounter}`
      lastSessionId = sessionId
      if (config.emitForeignBeforeReply) {
        update('foreign-session', { sessionUpdate: 'usage_update', used: 9_999, size: 10_000 })
        update('foreign-session', {
          sessionUpdate: 'available_commands_update',
          availableCommands: [{ name: 'compact' }]
        })
      }
      if (config.emitLateForClosedOnNew && sessionCounter > 1) {
        update(config.emitLateForClosedOnNew, {
          sessionUpdate: 'usage_update',
          used: 88_888,
          size: 100_000
        })
      }
      emitCommands(sessionId, config.announceOnNew)
      return answer({ sessionId, configOptions: configOptions() })
    }

    if (method === 'session/resume') {
      if (config.useLoadFallback) return fail(-32601, 'Method not found')
      return handleResumeOrLoad(String(params?.sessionId ?? lastSessionId), true, answer)
    }

    if (method === 'session/load') {
      return handleResumeOrLoad(String(params?.sessionId ?? lastSessionId), false, answer)
    }

    if (method === 'session/close') {
      const sessionId = String(params?.sessionId ?? lastSessionId)
      answer({})
      if (config.emitLateAfterClose) {
        update(sessionId, { sessionUpdate: 'usage_update', used: 88_888, size: 100_000 })
        update(sessionId, {
          sessionUpdate: 'available_commands_update',
          availableCommands: [{ name: 'compact' }]
        })
      }
      return
    }

    if (method === 'session/set_model') {
      if (config.failModelSwitch) return fail(-32602, 'Unsupported model')
      currentModel = String(params?.modelId ?? currentModel)
      const sessionId = String(params?.sessionId ?? lastSessionId)
      update(sessionId, { sessionUpdate: 'config_option_update', configOptions: configOptions() })
      return answer({})
    }

    if (method === 'session/set_config_option') {
      if (config.failModelSwitch) return fail(-32602, 'Unsupported model')
      if (params?.configId === 'model') currentModel = String(params.value)
      return answer({ configOptions: configOptions() })
    }

    if (method === 'session/prompt') {
      if (config.exitOnPrompt) process.exit(1)
      const sessionId = String(params?.sessionId ?? lastSessionId)
      const prompt = Array.isArray(params?.prompt)
        ? (params.prompt as Array<{ text?: string }>).map((part) => part.text ?? '').join('')
        : ''
      logPrompt(sessionId, prompt)
      if (config.emitForeignBeforeReply) {
        update('foreign-session', { sessionUpdate: 'usage_update', used: 77_777, size: 100_000 })
      }
      if (config.refusePrompt) return answer({ stopReason: 'refusal' })
      if (config.usageOnTurn) {
        update(sessionId, {
          sessionUpdate: 'usage_update',
          ...config.usageOnTurn,
          ...(config.turnUsageMeta
            ? { _meta: { antigravity: { turnUsage: { inputTokens: 100 } } } }
            : {})
        })
      }
      if (config.emitModelSwitchOnTurn && prompt === config.emitModelSwitchOnTurn) {
        currentModel = 'model-b'
        update(sessionId, { sessionUpdate: 'config_option_update', configOptions: configOptions() })
      }
      if (config.revokeCommandsAfterTurn) {
        emitCommands(sessionId, ['usage'])
      }
      return answer({ stopReason: 'end_turn' })
    }

    answer({})
  })
}
