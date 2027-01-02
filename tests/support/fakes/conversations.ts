import { FakeRefusal, send, serveFakeCodex, type FakeSkill, type FakeTurn } from '../fakeCodex.ts'

const directory = process.cwd()
const governedWorkspace = process.env.GOVERNED_WORKSPACE
const superpowers = [
  'brainstorming',
  'writing-plans',
  'executing-plans',
  'requesting-code-review',
  'test-driven-development',
  'verification-before-completion'
]
const threads = new Set<string>()
let skillVersion = 1
let pluginHydrated = false
let running: FakeTurn
let externalAnswers = 0

function skills(cwd: string): FakeSkill[] {
  const repositorySkill = (name: string, description: string): FakeSkill => ({
    name,
    description,
    path: `${cwd}/${name}/SKILL.md`,
    scope: 'repo',
    enabled: true
  })
  const installed: FakeSkill[] = [
    repositorySkill('review', `Review the current change ${skillVersion}`),
    { ...repositorySkill('disabled', 'Disabled skill'), enabled: false },
    { ...repositorySkill('model-only', 'Model-only skill'), userInvocable: false }
  ]
  if (process.env.DUPLICATE_SKILLS)
    installed.splice(1, 0, {
      ...repositorySkill('review', 'Personal review'),
      path: `${cwd}/personal-review/SKILL.md`,
      scope: 'user'
    })
  if (process.env.SUPERPOWERS && pluginHydrated)
    installed.unshift(
      ...superpowers.map((name): FakeSkill => ({
        ...repositorySkill(name, name),
        name: `superpowers:${name}`,
        scope: 'user'
      }))
    )
  return installed
}

function requireSafePolicy(params: {
  cwd: string
  sandbox: string
  approvalPolicy: string
  serviceName?: string
}): void {
  const governed = params.cwd === governedWorkspace
  const safe =
    (params.cwd === directory || governed) &&
    (params.sandbox === 'read-only' || (governed && params.sandbox === 'workspace-write')) &&
    (params.approvalPolicy === 'never' || (governed && params.approvalPolicy !== 'never')) &&
    params.serviceName === 'cubit'
  if (!safe) throw new FakeRefusal('unsafe')
}

function askForStaleApproval(turn: FakeTurn): void {
  turn.ask('stale-approval', 'item/commandExecution/requestApproval', {
    turnId: 'provider-turn-previous',
    itemId: 'old-command',
    cwd: directory,
    commandActions: []
  })
}

function acceptTurn(turn: FakeTurn): void {
  const { params, prompt } = turn
  const planningContent = process.env.EXPECTED_PLANNING_CONTENT
  if (
    turn.number === 1 &&
    planningContent &&
    (!prompt.includes(planningContent) || prompt.includes('CHANGED_DESCRIPTION'))
  )
    throw new FakeRefusal('wrong planning content')
  if (prompt === '$review selected') {
    const expected = [
      { type: 'skill', name: 'review', path: `${directory}/review/SKILL.md` },
      { type: 'text', text: '$review selected' }
    ]
    if (JSON.stringify(params.input) !== JSON.stringify(expected))
      throw new FakeRefusal('wrong skill input')
  }
  if (prompt === 'selected' && (params.model !== 'configured-model' || params.effort !== 'high'))
    throw new FakeRefusal('wrong target')
  if (/^(FINAL_)?PLAN_RESPONSE:/.test(prompt) && params.sandboxPolicy.type !== 'readOnly')
    throw new FakeRefusal('planning must be read only')
  if (prompt === 'stale callback') askForStaleApproval(turn)
}

function sendStaleItems(turn: FakeTurn): void {
  turn.notify('item/started', { item: { type: 'agentMessage', id: 'answer', text: '' } })
  for (const item of [
    { type: 'agentMessage', id: 'stale', text: 'Ignored stale reply' },
    { type: 'plan', id: 'stale-plan', text: 'Ignored stale plan' }
  ])
    turn.notify('item/completed', { turnId: 'stale-turn', item })
}

function nativePlan(turn: FakeTurn, requested: string): void {
  const text = requested === 'OVERSIZED' ? 'x'.repeat(100_001) : requested
  sendStaleItems(turn)
  turn.notify('item/started', { item: { type: 'plan', id: 'plan', text: '' } })
  turn.notify('item/plan/delta', { itemId: 'plan', delta: 'Incomplete streamed plan' })
  turn.completeItem({ type: 'plan', id: 'plan', text })
  if (!text.startsWith('# Native')) turn.answer('Implementation plan created.')
  turn.finish()
}

function correctedResponse(turn: FakeTurn, text: string): void {
  sendStaleItems(turn)
  turn.delta('Partial reply that will be corrected')
  turn.answer(text)
  turn.answer('Final-only message.', { id: 'second' })
  turn.finish()
}

function streamedPlan(turn: FakeTurn, text: string): void {
  turn.delta(text, 'plan')
  turn.finish()
}

function finalizedPlan(turn: FakeTurn, text: string): void {
  turn.delta(text.slice(0, 20), 'plan')
  turn.answer(text, { id: 'plan' })
  turn.finish()
}

function longCommand(turn: FakeTurn, rest: string): void {
  const output = 'Repository files read.'
  turn.notify('item/commandExecution/outputDelta', { itemId: 'long-command', delta: output })
  turn.completeItem({
    type: 'commandExecution',
    id: 'long-command',
    command: 'Read files '.repeat(100),
    status: 'completed',
    aggregatedOutput: output,
    exitCode: 0
  })
  if (rest.endsWith('HOLD')) return
  turn.delta('What should the initial tab be called?')
  turn.finish()
}

function paragraphs(turn: FakeTurn): void {
  turn.delta('Hello ', 'first')
  turn.delta('world', 'first')
  turn.delta('Another ', 'second')
  turn.delta('message.', 'second')
  turn.finish()
}

function greet(turn: FakeTurn): void {
  turn.delta('Hello ')
  turn.delta('world')
  turn.finish()
}

function oversized(turn: FakeTurn): void {
  for (let index = 0; index < 10; index++) turn.delta('x'.repeat(100_000))
  turn.delta('x')
}

function sendActivity(turn: FakeTurn): void {
  const command = {
    type: 'commandExecution',
    id: 'command',
    command: 'pnpm test',
    cwd: directory,
    commandActions: []
  }
  const reasoning = { itemId: 'reasoning' }
  turn.notify('item/commandExecution/outputDelta', { itemId: 'command', delta: 'passing\n' })
  turn.notify('item/started', { item: { ...command, status: 'inProgress' } })
  turn.completeItem({
    ...command,
    status: 'completed',
    aggregatedOutput: 'passing\n',
    exitCode: 0,
    durationMs: 12
  })
  turn.completeItem({
    type: 'fileChange',
    id: 'change',
    changes: [{ path: 'src/a.ts', kind: { type: 'update', move_path: null }, diff: '+safe' }],
    status: 'declined'
  })
  turn.notify('item/reasoning/summaryTextDelta', {
    ...reasoning,
    delta: 'Checked the public seam.',
    summaryIndex: 0
  })
  turn.completeItem({
    type: 'reasoning',
    id: 'reasoning',
    summary: ['Checked the public seam.'],
    content: ['hidden']
  })
  turn.notify('item/reasoning/textDelta', { ...reasoning, delta: 'hidden', contentIndex: 0 })
  turn.notify('item/started', {
    item: {
      type: 'mcpToolCall',
      id: 'orphan',
      server: 'docs',
      tool: 'search',
      status: 'inProgress',
      arguments: {}
    }
  })
  turn.notify('error', { error: { message: 'Retrying connection' }, willRetry: true })
  turn.notify('error', { error: { message: 'Tool warning' }, willRetry: false })
}

function askExternalTools(turn: FakeTurn): void {
  const call = {
    type: 'mcpToolCall',
    id: 'read-call',
    server: 'docs',
    tool: 'search',
    arguments: { query: 'policy' }
  }
  turn.notify('item/started', { item: { ...call, status: 'inProgress' } })
  turn.notify('item/mcpToolCall/progress', { itemId: 'read-call', message: 'Searching' })
  turn.completeItem({ ...call, status: 'completed', result: { content: 'Found' } })
  turn.ask('app-approval', 'item/tool/requestUserInput', {
    itemId: 'write-call',
    questions: [
      {
        id: 'approval',
        header: 'Approve',
        question: 'Create item?',
        options: [{ label: 'Accept' }, { label: 'Decline' }]
      }
    ]
  })
  const elicit = (id: string, request: object): void =>
    turn.ask(id, 'mcpServer/elicitation/request', {
      serverName: 'docs',
      mode: 'form',
      ...request
    })
  elicit('mcp-approval', {
    message: 'Approve mutation',
    requestedSchema: { type: 'object' },
    _meta: { codex_approval_kind: 'mcp_tool_call' }
  })
  elicit('mcp-elicitation', {
    message: 'Choose topic',
    requestedSchema: {
      type: 'object',
      properties: { topic: { type: 'string', enum: ['policy'] } },
      required: ['topic']
    }
  })
}

function askSupervisedCommand(turn: FakeTurn): void {
  turn.ask('supervised-approval', 'item/commandExecution/requestApproval', {
    itemId: 'read-command',
    cwd: governedWorkspace,
    commandActions: [
      { type: 'read', command: 'git status', name: 'Git status', path: governedWorkspace }
    ]
  })
}

/** Ordinary prompts answer after the Turn started, as a model would. */
function answerLater(turn: FakeTurn): void {
  const { prompt } = turn
  if (prompt.includes('Inspect diagram') && turn.number === 1) return turn.finish('failed')
  if (prompt === 'malformed') return turn.delta(42)
  if (prompt === 'oversized') return oversized(turn)
  if (prompt === 'stop') return turn.delta('Partial')
  turn.delta('Hello ')
  if (prompt === 'activity') sendActivity(turn)
  if (prompt.endsWith('external tools')) return askExternalTools(turn)
  if (prompt.includes('SUPERVISED')) return askSupervisedCommand(turn)
  if (prompt.includes('HOLD')) return
  turn.delta('world')
  turn.finish()
}

/** Prompts that choose what the Turn sends; the text after the prefix is its argument. */
const promptedTurns: Array<[prefix: string, run: (turn: FakeTurn, rest: string) => void]> = [
  ['NATIVE_PLAN:', nativePlan],
  ['FINAL_RESPONSE:', correctedResponse],
  ['PLAN_RESPONSE:', streamedPlan],
  ['FINAL_PLAN_RESPONSE:', finalizedPlan],
  ['long command', longCommand]
]

function runTurn(turn: FakeTurn): void {
  const { prompt } = turn
  running = turn
  if (prompt === 'paragraphs') return paragraphs(turn)
  if (prompt === 'immediate') return greet(turn)
  const prompted = promptedTurns.find(([prefix]) => prompt.startsWith(prefix))
  if (prompted) return prompted[1](turn, prompt.slice(prompted[0].length))
  setTimeout(() => answerLater(turn), 5)
}

serveFakeCodex({
  skills(cwd, { forceReload }) {
    const listed = skills(cwd)
    if (!forceReload)
      setTimeout(() => {
        skillVersion = 2
        send({ method: 'skills/changed', params: {} })
      }, 5)
    return listed
  },
  startThread(params) {
    requireSafePolicy(params)
    const id = threads.size ? `provider-thread-${threads.size + 1}` : 'provider-thread'
    threads.add(id)
    return id
  },
  resumeThread(params) {
    requireSafePolicy(params)
    if (!threads.has(params.threadId)) throw new FakeRefusal('wrong thread')
  },
  acceptTurn,
  runTurn,
  steerTurn({ threadId, expectedTurnId, input }) {
    if (threadId !== running.params.threadId || expectedTurnId !== running.id)
      throw new FakeRefusal(`expected active turn id \`${expectedTurnId}\``, -32600)
    const text = input.find((item) => item.type === 'text')?.text ?? ''
    if (text === 'refuse') {
      setTimeout(() => running.finish(), 50)
      throw new FakeRefusal('cannot steer a review turn', -32600)
    }
    if (text === 'too late') {
      running.finish()
      throw new FakeRefusal('no active turn to steer', -32600)
    }
    setTimeout(() => {
      running.delta(JSON.stringify(input))
      running.finish()
    }, 5)
  },
  interruptTurn: () => void setTimeout(() => running.finish('interrupted'), 5),
  answered(id, { decision, action, content }) {
    const expected =
      (id === 'app-approval' && decision === 'decline') ||
      (['mcp-approval', 'mcp-elicitation'].includes(String(id)) &&
        action === 'decline' &&
        content === null)
    if (expected) externalAnswers += 1
    if (externalAnswers === 3) {
      externalAnswers = 0
      running.finish()
    }
    if (id === 'supervised-approval') running.finish()
  },
  methods: {
    'plugin/read'() {
      pluginHydrated = true
      if (!process.env.SUPERPOWERS) throw new FakeRefusal('Not installed', -32601)
      return { plugin: { summary: { installed: true, enabled: true } } }
    },
    'experimentalFeature/list': () => ({
      data: [
        {
          name: 'multi_agent',
          enabled: process.env.DELEGATION_ENABLED === '1',
          stage: 'stable'
        }
      ],
      nextCursor: null
    })
  }
})
