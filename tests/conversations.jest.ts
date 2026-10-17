import { implementationPlanSections } from '../src/shared/implementationPlan.ts'
import { workItemSchema } from '../src/shared/projects.ts'
import {
  getPlanningProposal,
  getSavedPlans,
  isPlanningEstimatePending
} from '../src/shared/planning.ts'
import { getWorkItemLifecycle } from '../src/shared/workItemLifecycle.ts'
import { setTimeout as delay } from 'node:timers/promises'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { ConversationService } from '../src/main/conversations/ConversationService.ts'
import { CodexConversation } from '../src/main/conversations/CodexConversation.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'
import { conversationRequestSchema, type ConversationEvent } from '../src/shared/conversations.ts'
import { createWorkItemTimelineEntry } from '../src/shared/workItemTimeline.ts'

const executeFile = promisify(execFile)

const fakeServer = String.raw`
  const rl = require('node:readline').createInterface({ input: process.stdin });
  const send = value => process.stdout.write(JSON.stringify(value) + '\n');
  let thread = 0;
  let turn = 0;
  let skillVersion = 1;
  let externalResponses = 0;
  let lastThreadId = '';
  const threads = new Set();
  rl.on('line', line => {
    const message = JSON.parse(line);
    if (message.method === 'skills/list') {
      const cwd = message.params.cwds[0];
      send({ id: message.id, result: { data: [{ cwd, skills: [
        { name: 'review', description: 'Review the current change ' + skillVersion, path: cwd + '/review/SKILL.md', scope: 'repo', enabled: true },
        { name: 'disabled', description: 'Disabled skill', path: cwd + '/disabled/SKILL.md', scope: 'repo', enabled: false },
        { name: 'model-only', description: 'Model-only skill', path: cwd + '/model-only/SKILL.md', scope: 'repo', enabled: true, userInvocable: false }
      ], errors: [] }] } });
      if (!message.params.forceReload) setTimeout(() => { skillVersion = 2; send({ method: 'skills/changed', params: {} }); }, 5);
      return;
    }
    const policyIsSafe = (message.params?.cwd === process.cwd() ||
      message.params?.cwd === process.env.GOVERNED_WORKSPACE) &&
      (message.params?.sandbox === 'read-only' ||
        (message.params?.cwd === process.env.GOVERNED_WORKSPACE && message.params?.sandbox === 'workspace-write')) &&
      (message.params?.approvalPolicy === 'never' ||
        (message.params?.cwd === process.env.GOVERNED_WORKSPACE && message.params?.approvalPolicy === 'on-request')) &&
      message.params?.serviceName === 'cubit';
    if (message.method === 'thread/start') {
      const id = ++thread === 1 ? 'provider-thread' : 'provider-thread-' + thread;
      const valid = policyIsSafe;
      threads.add(id);
      return send(valid
        ? { id: message.id, result: { thread: { id } } }
        : { id: message.id, error: { code: -1, message: 'unsafe' } });
    }
    if (message.method === 'thread/resume') return send(policyIsSafe && threads.has(message.params.threadId)
      ? { id: message.id, result: { thread: { id: message.params.threadId } } }
      : { id: message.id, error: { code: -2, message: 'wrong thread' } });
    if (message.method === 'turn/start') {
      turn += 1;
      const id = 'provider-turn-' + turn;
      lastThreadId = message.params.threadId;
      const prompt = message.params.input.find(item => item.type === 'text').text;
      if (turn === 1 && process.env.EXPECTED_PLANNING_CONTENT &&
          (!prompt.includes(process.env.EXPECTED_PLANNING_CONTENT) || prompt.includes('CHANGED_DESCRIPTION')))
        return send({ id: message.id, error: { code: -5, message: 'wrong planning content' } });
      if (prompt === '$review selected' && JSON.stringify(message.params.input) !== JSON.stringify([
        { type: 'skill', name: 'review', path: process.cwd() + '/review/SKILL.md' },
        { type: 'text', text: '$review selected' }
      ])) return send({ id: message.id, error: { code: -4, message: 'wrong skill input' } });
      if (prompt === 'stale callback')
        send({ id: 'stale-approval', method: 'item/commandExecution/requestApproval', params: {
          threadId: message.params.threadId, turnId: 'provider-turn-previous', itemId: 'old-command',
          cwd: process.cwd(), commandActions: []
        } });
      if (prompt === 'selected' && (message.params.model !== 'configured-model' || message.params.effort !== 'high'))
        return send({ id: message.id, error: { code: -3, message: 'wrong target' } });
      if (prompt.startsWith('PLAN_RESPONSE:')) {
        if (message.params.sandboxPolicy.type !== 'readOnly')
          return send({ id: message.id, error: { code: -6, message: 'planning must be read only' } });
        send({ id: message.id, result: { turn: { id, status: 'inProgress' } } });
        send({ method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId: 'plan', delta: prompt.slice('PLAN_RESPONSE:'.length) } });
        send({ method: 'turn/completed', params: { threadId: message.params.threadId, turn: { id, status: 'completed' } } });
        return;
      }
      if (prompt.startsWith('long command')) {
        send({ id: message.id, result: { turn: { id, status: 'inProgress' } } });
        const params = { threadId: message.params.threadId, turnId: id };
        send({ method: 'item/commandExecution/outputDelta', params: { ...params, itemId: 'long-command', delta: 'Repository files read.' } });
        send({ method: 'item/completed', params: { ...params, item: { type: 'commandExecution', id: 'long-command', command: 'Read files '.repeat(100), status: 'completed', aggregatedOutput: 'Repository files read.', exitCode: 0 } } });
        if (prompt.endsWith('HOLD')) return;
        send({ method: 'item/agentMessage/delta', params: { ...params, itemId: 'answer', delta: 'What should the initial tab be called?' } });
        send({ method: 'turn/completed', params: { threadId: params.threadId, turn: { id, status: 'completed' } } });
        return;
      }
      if (prompt === 'paragraphs') {
        send({ id: message.id, result: { turn: { id, status: 'inProgress' } } });
        for (const [itemId, delta] of [['first', 'Hello '], ['first', 'world'], ['second', 'Another '], ['second', 'message.']])
          send({ method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId, delta } });
        send({ method: 'turn/completed', params: { threadId: message.params.threadId, turn: { id, status: 'completed' } } });
        return;
      }
      if (prompt === 'immediate') {
        return process.stdout.write([
          { id: message.id, result: { turn: { id, status: 'inProgress' } } },
          { method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId: 'item', delta: 'Hello ' } },
          { method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId: 'item', delta: 'world' } },
          { method: 'turn/completed', params: { threadId: message.params.threadId, turn: { id, status: 'completed' } } }
        ].map(JSON.stringify).join('\n') + '\n');
      }
      send({ id: message.id, result: { turn: { id, status: 'inProgress' } } });
      setTimeout(() => {
        if (prompt === 'malformed')
          return send({ method: 'item/agentMessage/delta', params: { threadId: 'provider-thread', turnId: id, itemId: 'item', delta: 42 } });
        if (prompt === 'oversized') {
          for (let index = 0; index < 10; index++)
            send({ method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId: 'item', delta: 'x'.repeat(100000) } });
          send({ method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId: 'item', delta: 'x' } });
          return;
        }
        send({ method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId: 'item', delta: prompt === 'stop' ? 'Partial' : 'Hello ' } });
        if (prompt === 'activity') {
          send({ method: 'item/commandExecution/outputDelta', params: { threadId: message.params.threadId, turnId: id, itemId: 'command', delta: 'passing\n' } });
          send({ method: 'item/started', params: { threadId: message.params.threadId, turnId: id, item: { type: 'commandExecution', id: 'command', command: 'pnpm test', cwd: process.cwd(), status: 'inProgress', commandActions: [] } } });
          send({ method: 'item/completed', params: { threadId: message.params.threadId, turnId: id, item: { type: 'commandExecution', id: 'command', command: 'pnpm test', cwd: process.cwd(), status: 'completed', commandActions: [], aggregatedOutput: 'passing\n', exitCode: 0, durationMs: 12 } } });
          send({ method: 'item/completed', params: { threadId: message.params.threadId, turnId: id, item: { type: 'fileChange', id: 'change', changes: [{ path: 'src/a.ts', kind: 'update', diff: '+safe' }], status: 'declined' } } });
          send({ method: 'item/reasoning/summaryTextDelta', params: { threadId: message.params.threadId, turnId: id, itemId: 'reasoning', delta: 'Checked the public seam.', summaryIndex: 0 } });
          send({ method: 'item/completed', params: { threadId: message.params.threadId, turnId: id, item: { type: 'reasoning', id: 'reasoning', summary: ['Checked the public seam.'], content: ['hidden'] } } });
          send({ method: 'item/reasoning/textDelta', params: { threadId: message.params.threadId, turnId: id, itemId: 'reasoning', delta: 'hidden', contentIndex: 0 } });
          send({ method: 'item/started', params: { threadId: message.params.threadId, turnId: id, item: { type: 'mcpToolCall', id: 'orphan', server: 'docs', tool: 'search', status: 'inProgress', arguments: {} } } });
          send({ method: 'error', params: { threadId: message.params.threadId, turnId: id, error: { message: 'Retrying connection' }, willRetry: true } });
          send({ method: 'error', params: { threadId: message.params.threadId, turnId: id, error: { message: 'Tool warning' }, willRetry: false } });
        }
        if (prompt.endsWith('external tools')) {
          send({ method: 'item/started', params: { threadId: message.params.threadId, turnId: id, item: { type: 'mcpToolCall', id: 'read-call', server: 'docs', tool: 'search', status: 'inProgress', arguments: { query: 'policy' } } } });
          send({ method: 'item/mcpToolCall/progress', params: { threadId: message.params.threadId, turnId: id, itemId: 'read-call', message: 'Searching' } });
          send({ method: 'item/completed', params: { threadId: message.params.threadId, turnId: id, item: { type: 'mcpToolCall', id: 'read-call', server: 'docs', tool: 'search', status: 'completed', arguments: { query: 'policy' }, result: { content: 'Found' } } } });
          send({ id: 'app-approval', method: 'item/tool/requestUserInput', params: { threadId: message.params.threadId, turnId: id, itemId: 'write-call', questions: [{ id: 'approval', header: 'Approve', question: 'Create item?', options: [{ label: 'Accept' }, { label: 'Decline' }] }] } });
          send({ id: 'mcp-approval', method: 'mcpServer/elicitation/request', params: { threadId: message.params.threadId, turnId: id, serverName: 'docs', request: { mode: 'form', message: 'Approve mutation', requestedSchema: { type: 'object' }, meta: { codex_approval_kind: 'mcp_tool_call' } } } });
          send({ id: 'mcp-elicitation', method: 'mcpServer/elicitation/request', params: { threadId: message.params.threadId, turnId: id, serverName: 'docs', request: { mode: 'form', message: 'Choose topic', requestedSchema: { type: 'object', properties: { topic: { type: 'string', enum: ['policy'] } }, required: ['topic'] } } } });
          return;
        }
        if (prompt.includes('SUPERVISED')) {
          send({ id: 'supervised-approval', method: 'item/commandExecution/requestApproval', params: {
            threadId: message.params.threadId, turnId: id, itemId: 'read-command',
            cwd: process.env.GOVERNED_WORKSPACE,
            commandActions: [{ type: 'read', command: 'git status', name: 'Git status', path: process.env.GOVERNED_WORKSPACE }]
          } });
          return;
        }
        if (prompt.includes('HOLD')) return;
        if (prompt !== 'stop') {
          send({ method: 'item/agentMessage/delta', params: { threadId: message.params.threadId, turnId: id, itemId: 'item', delta: 'world' } });
          send({ method: 'turn/completed', params: { threadId: message.params.threadId, turn: { id, status: 'completed' } } });
        }
      }, 5);
      return;
    }
    if (message.id === 'app-approval' && message.result?.decision === 'decline') externalResponses++;
    if (message.id === 'mcp-approval' && message.result?.action === 'decline' && message.result?.content === null) externalResponses++;
    if (message.id === 'mcp-elicitation' && message.result?.action === 'accept' && message.result?.content?.topic === 'policy') externalResponses++;
    if (externalResponses === 3) {
      externalResponses = 0;
      send({ method: 'turn/completed', params: { threadId: 'provider-thread', turn: { id: 'provider-turn-' + turn, status: 'completed' } } });
    }
    if (message.id === 'supervised-approval' && ['accept', 'decline'].includes(message.result?.decision))
      send({ method: 'turn/completed', params: { threadId: lastThreadId, turn: { id: 'provider-turn-' + turn, status: 'completed' } } });
    if (message.method === 'turn/interrupt') {
      send({ id: message.id, result: {} });
      setTimeout(() => send({ method: 'turn/completed', params: { threadId: message.params.threadId, turn: { id: message.params.turnId, status: 'interrupted' } } }), 5);
    }
  });
`

async function waitFor(check: () => boolean, timeout = 7_000): Promise<void> {
  const expires = Date.now() + timeout
  while (!check() && Date.now() < expires) await delay(10)
  expect(check()).toBe(true)
}

interface ConversationFixture {
  child: OwnedProcess
  events: ConversationEvent[]
  service: ConversationService
  skillEvents: Array<{
    projectId: string
    skills: Array<{ name: string; description: string }>
    target: null | { providerId: string; modelId: string; effort: string | null }
  }>
}

function createFixture(repository: string, projectId?: string): ConversationFixture {
  const events: ConversationEvent[] = []
  const skillEvents: ConversationFixture['skillEvents'] = []
  let processStopped = (): void => {}
  const child = new OwnedProcess(
    process.execPath,
    ['-e', fakeServer],
    process.env,
    repository,
    true,
    () => processStopped()
  )
  const service = new ConversationService(
    async (requestedProjectId) => {
      if (projectId) expect(requestedProjectId).toBe(projectId)
      return repository
    },
    async () => ({ process: child, model: projectId ? 'configured-model' : undefined }),
    (event) => events.push(event),
    undefined,
    undefined,
    undefined,
    (event) => skillEvents.push(event)
  )
  processStopped = () => service.processStopped()
  return { child, events, service, skillEvents }
}

describe('public Conversation contract', () => {
  test('routes safe and unsafe command approvals by permission level', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-permissions-'))
    const child = new OwnedProcess(
      process.execPath,
      ['-e', fakeServer],
      { ...process.env, GOVERNED_WORKSPACE: repository },
      repository,
      true,
      () => {}
    )
    const events: ReturnType<CodexConversation['projection']>[] = []
    const conversation = new CodexConversation(crypto.randomUUID(), (next) => {
      events.push(next)
    })
    try {
      await conversation.send(
        'SUPERVISED safe',
        repository,
        async () => ({ process: child }),
        undefined,
        undefined,
        { permission: 'allowSafe' }
      )
      await waitFor(() => events.at(-1)?.status === 'completed')
      expect(events.at(-1)?.turns.at(-1)?.activities.at(-1)?.status).toBe('completed')
      await conversation.send(
        'SUPERVISED ask',
        repository,
        async () => ({ process: child }),
        undefined,
        undefined,
        { permission: 'alwaysAsk' }
      )
      await waitFor(() => events.at(-1)?.turns.at(-1)?.activities.at(-1)?.status === 'pending')
      const activityId = events.at(-1)!.turns.at(-1)!.activities.at(-1)!.id
      await conversation.respondToPermission(activityId, 'allowOnce')
      await waitFor(() => events.at(-1)?.status === 'completed')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('marks branches descended from the primary branch as owned', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-branches-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-worktree-labels-'))
    const projectId = crypto.randomUUID()
    const workItemId = crypto.randomUUID()
    const git = (args: string[]): Promise<unknown> => executeFile('git', args, { cwd: repository })
    try {
      await git(['init', '-b', 'primary'])
      await git(['config', 'user.email', 'test@example.com'])
      await git(['config', 'user.name', 'Test'])
      await writeFile(join(repository, 'file.txt'), 'primary')
      await git(['add', 'file.txt'])
      await git(['commit', '-m', 'primary'])
      const baseCommit = (
        await executeFile('git', ['rev-parse', 'HEAD'], { cwd: repository })
      ).stdout.trim()
      await git(['branch', 'child'])
      await git(['switch', '--orphan', 'unrelated'])
      await writeFile(join(repository, 'other.txt'), 'unrelated')
      await git(['add', 'other.txt'])
      await git(['commit', '-m', 'unrelated'])
      await git(['switch', 'primary'])
      const persistence = new PersistenceService(userData)
      expect(
        (
          await persistence.update((state) => ({
            ok: true,
            value: {
              ...state,
              projects: [
                {
                  id: projectId,
                  name: 'Project',
                  description: '',
                  color: 'theme',
                  repositoryLocation: repository
                }
              ],
              workItems: [
                {
                  id: workItemId,
                  projectId,
                  name: 'Make todo pink',
                  description: '',
                  assistanceMode: true,
                  ordering: 0,
                  timeline: [
                    createWorkItemTimelineEntry({
                      type: 'work_item_created',
                      description: 'Created.'
                    })
                  ],
                  promotion: null,
                  manualPlanningResult: null,
                  workspace: { baseCommit, branch: 'primary' },
                  implementationRuns: []
                }
              ]
            }
          }))
        ).ok
      ).toBe(true)
      const service = new ConversationService(
        async () => repository,
        async () => {
          throw new Error('Unexpected connection')
        },
        () => {},
        persistence,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        async () => repository
      )
      const reply = await service.request({ action: 'gitContext', projectId, workItemId: null })
      expect(reply.ok && reply.gitContext?.worktreeLabel).toBe('Current checkout')
      expect(reply.ok && reply.gitContext?.branches).toEqual(
        expect.arrayContaining([
          { name: 'primary', owned: true },
          { name: 'child', owned: true },
          { name: 'unrelated', owned: false }
        ])
      )
      const managed = await service.request({ action: 'gitContext', projectId, workItemId })
      expect(managed.ok && managed.gitContext?.worktreeLabel).toBe('Make todo pink')
    } finally {
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('opens an existing assisted Work Item and implements its accepted Plan', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-existing-item-repository-'))
    const workspace = await mkdtemp(join(tmpdir(), 'cubit-existing-item-workspace-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-existing-item-state-'))
    const projectId = crypto.randomUUID()
    const workItemId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    const events: ConversationEvent[] = []
    const child = new OwnedProcess(
      process.execPath,
      ['-e', fakeServer],
      { ...process.env, GOVERNED_WORKSPACE: workspace, EXPECTED_PLANNING_CONTENT: 'MAKE_PINK' },
      repository,
      true,
      () => {}
    )
    const target = { providerId: 'codex' as const, modelId: 'configured-model', effort: null }
    const profile = {
      target,
      accessScope: 'workspace-write' as const,
      interactionMode: 'autonomous' as const,
      executionLimits: { wallClockMinutes: 90 }
    }
    expect(
      (
        await persistence.update((state) => ({
          ok: true,
          value: {
            ...state,
            projects: [
              {
                id: projectId,
                name: 'Project',
                description: '',
                color: 'theme',
                repositoryLocation: repository
              }
            ],
            workItems: [
              {
                id: workItemId,
                projectId,
                name: 'Make todo pink',
                description: 'MAKE_PINK',
                assistanceMode: true,
                ordering: 0,
                timeline: [
                  createWorkItemTimelineEntry({
                    type: 'work_item_created',
                    description: 'Created.'
                  }),
                  createWorkItemTimelineEntry({
                    type: 'implementation_plan_ready',
                    description: 'Implementation Plan ready.',
                    payload: 'MAKE_PINK'
                  }),
                  createWorkItemTimelineEntry({
                    type: 'implementation_plan_accepted',
                    description: 'Implementation Plan accepted.'
                  })
                ],
                promotion: null,
                manualPlanningResult: null,
                workspace: { baseCommit: 'a'.repeat(40), branch: 'cubit/test' },
                implementationRuns: []
              }
            ]
          }
        }))
      ).ok
    ).toBe(true)
    const service = new ConversationService(
      async () => repository,
      async () => ({ process: child, model: target.modelId }),
      (event) => events.push(event),
      persistence,
      () => [{ ...target, name: 'Codex', efforts: null, defaultEffort: null }],
      () => target,
      () => {},
      () => {},
      () => {},
      async () => workspace
    )
    try {
      expect((await service.load()).ok).toBe(true)
      const opened = await service.request({ action: 'bindWorkItem', workItemId })
      expect(opened.ok && opened.conversation).toMatchObject({
        title: 'Make todo pink',
        workItemId,
        turns: []
      })
      if (!opened.ok || !opened.conversation) return
      const conversationId = opened.conversation.id
      const reopened = await service.request({ action: 'bindWorkItem', workItemId })
      expect(reopened.ok && reopened.conversation?.id).toBe(conversationId)
      expect(
        (
          await persistence.update((state) => ({
            ok: true,
            value: {
              ...state,
              workItems: state.workItems.map((item) =>
                item.id === workItemId ? { ...item, description: 'CHANGED_DESCRIPTION' } : item
              )
            }
          }))
        ).ok
      ).toBe(true)
      const started = await service.request({
        action: 'startImplementation',
        conversationId,
        profile
      })
      expect(started.ok).toBe(true)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const finished = await persistence.load()
      expect(finished.ok && finished.value.workItems[0].implementationRuns[0]).toMatchObject({
        status: 'active',
        profile
      })
      expect(events.at(-1)?.conversation.turns.at(-1)?.assistantText).toBe('Hello world')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(workspace, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('starts, pauses, resumes, and finishes a governed Run in one Workspace', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-governed-repository-'))
    const workspace = await mkdtemp(join(tmpdir(), 'cubit-governed-workspace-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-governed-state-'))
    await executeFile('git', ['init'], { cwd: workspace })
    await writeFile(join(workspace, 'tracked.txt'), 'base')
    await executeFile('git', ['add', '.'], { cwd: workspace })
    await executeFile(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base'],
      { cwd: workspace }
    )
    const { stdout: baseCommit } = await executeFile('git', ['rev-parse', 'HEAD'], {
      cwd: workspace
    })
    const projectId = crypto.randomUUID()
    const conversationId = crypto.randomUUID()
    const workItemId = crypto.randomUUID()
    const checkId = crypto.randomUUID()
    const now = new Date().toISOString()
    const persistence = new PersistenceService(userData)
    const events: ConversationEvent[] = []
    const child = new OwnedProcess(
      process.execPath,
      ['-e', fakeServer],
      { ...process.env, GOVERNED_WORKSPACE: workspace, EXPECTED_PLANNING_CONTENT: 'HOLD' },
      repository,
      true,
      () => {}
    )
    const profile = {
      target: { providerId: 'codex' as const, modelId: 'configured-model', effort: null },
      accessScope: 'workspace-write' as const,
      interactionMode: 'autonomous' as const,
      executionLimits: { wallClockMinutes: 90 }
    }
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: [
          {
            id: projectId,
            name: 'Project',
            description: '',
            color: 'theme',
            repositoryLocation: repository,
            checks: [
              {
                id: checkId,
                name: 'Smoke check',
                script: 'node -e "process.stdout.write(\'checked\')"'
              }
            ]
          }
        ],
        conversations: [
          {
            id: conversationId,
            projectId,
            title: 'HOLD',
            titleIsCustom: false,
            turns: [],
            selectedTurnId: null,
            status: 'idle',
            error: null,
            createdAt: now,
            updatedAt: now,
            provider: { threadId: null, turnId: null },
            target: profile.target,
            workItemId
          }
        ],
        workItems: [
          {
            id: workItemId,
            projectId,
            name: 'HOLD',
            description: 'HOLD',
            assistanceMode: true,
            ordering: 0,
            timeline: [
              createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created' }),
              createWorkItemTimelineEntry({
                type: 'implementation_plan_ready',
                description: 'Implementation Plan ready.',
                payload: 'HOLD'
              }),
              createWorkItemTimelineEntry({
                type: 'implementation_plan_accepted',
                description: 'Implementation Plan accepted.'
              })
            ],
            promotion: {
              sourceConversationId: conversationId,
              sourceObjectiveMessageId: crypto.randomUUID(),
              sourceDesignMessageId: crypto.randomUUID(),
              dirtyFiles: [],
              planningResult: { content: 'HOLD', acceptedAt: null }
            },
            workspace: { baseCommit: baseCommit.trim(), branch: 'cubit/test' },
            implementationRuns: []
          }
        ]
      }
    }))
    let claims = 0
    let releases = 0
    const service = new ConversationService(
      async () => repository,
      async () => ({ process: child, model: profile.target.modelId }),
      (event) => events.push(event),
      persistence,
      () => [
        {
          providerId: 'codex',
          modelId: profile.target.modelId,
          name: 'Codex',
          efforts: null,
          defaultEffort: null
        },
        {
          providerId: 'codex',
          modelId: 'another-model',
          name: 'Another model',
          efforts: ['high'],
          defaultEffort: 'high'
        }
      ],
      () => profile.target,
      () => {},
      () => {
        claims++
      },
      () => {
        releases++
      },
      async () => workspace
    )
    try {
      expect((await service.load()).ok).toBe(true)
      const start = (): ReturnType<ConversationService['request']> =>
        service.request({ action: 'startImplementation', conversationId, profile })
      const cancellable = await start()
      expect(cancellable.ok).toBe(true)
      await writeFile(join(workspace, 'cancelled-run.txt'), 'preserved')
      expect(
        await service.request({ action: 'cancelImplementation', conversationId })
      ).toMatchObject({ ok: true, conversation: { implementationRun: { status: 'cancelled' } } })
      const cancelled = await persistence.load()
      expect(cancelled.ok && cancelled.value.workItems[0].implementationRuns[0].status).toBe(
        'cancelled'
      )
      expect(await readFile(join(workspace, 'cancelled-run.txt'), 'utf8')).toBe('preserved')
      await rm(join(workspace, 'cancelled-run.txt'))

      const started = await start()
      expect(started.ok).toBe(true)
      if (!started.ok) return
      expect(started.conversation?.implementationRun).toMatchObject({ profile, status: 'active' })
      expect(started.conversation?.turns.at(-1)?.runId).toBe(
        started.conversation?.implementationRun?.id
      )
      expect(started.conversation?.turns.at(-1)?.promptOrigin).toBe('injected')
      expect(await start()).toEqual({ ok: false, error: 'A Conversation Turn is already active.' })
      expect(claims).toBe(2)
      await service.request({ action: 'pauseImplementation', conversationId })
      expect(releases).toBe(2)
      const state = await persistence.load()
      expect(state.ok && state.value.workItems[0].implementationRuns.at(-1)).toMatchObject({
        status: 'paused',
        profile
      })
      const stopped = await service.request({ action: 'read', conversationId })
      expect(stopped.ok && stopped.conversation?.turns.at(-1)).toMatchObject({
        assistantText: 'Hello ',
        status: 'interrupted'
      })
      expect(await service.request({ action: 'delete', conversationId })).toEqual({
        ok: false,
        error: 'Finish the active Run before deleting this Conversation.'
      })
      const threadId = stopped.ok && stopped.conversation?.provider.threadId
      const resumed = await service.request({ action: 'resumeImplementation', conversationId })
      expect(resumed.ok).toBe(true)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(events.at(-1)?.conversation.provider.threadId).toBe(threadId)
      expect(events.at(-1)?.conversation.turns.at(-1)?.runId).toBe(
        started.conversation?.implementationRun?.id
      )
      expect(
        events
          .at(-1)
          ?.conversation.turns.filter(
            ({ runId }) => runId === started.conversation?.implementationRun?.id
          )
      ).toHaveLength(2)
      expect(events.at(-1)?.conversation.turns.at(-1)?.promptOrigin).toBe('injected')
      expect(
        await service.request({ action: 'send', conversationId, prompt: 'activity' })
      ).toMatchObject({ ok: true })
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const activityState = await persistence.load()
      expect(
        activityState.ok ? activityState.value.workItems[0].timeline.map(({ type }) => type) : []
      ).toEqual(
        expect.arrayContaining([
          'implementation_agent_delta',
          'implementation_command_run',
          'implementation_tool_used',
          'implementation_warning',
          'implementation_error'
        ])
      )
      await writeFile(join(workspace, 'tracked.txt'), 'implemented')
      await executeFile('git', ['add', '.'], { cwd: workspace })
      await executeFile(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'implement'],
        { cwd: workspace }
      )
      await writeFile(join(workspace, 'untracked-result.txt'), 'uncommitted')
      expect(
        await service.request({ action: 'finishImplementation', conversationId })
      ).toMatchObject({
        ok: true,
        conversation: {
          implementationRun: {
            status: 'completed',
            profile,
            stageResult: {
              content: 'Hello world',
              changedFiles: ['tracked.txt', 'untracked-result.txt'],
              committedDiff: expect.stringContaining('implemented'),
              workingTreeDiff: expect.stringContaining('untracked-result.txt'),
              acceptedAt: expect.any(String)
            }
          }
        }
      })
      const reviewed = await persistence.load()
      expect(reviewed.ok && reviewed.value.workItems[0].timeline.at(-1)?.type).toBe(
        'checks_complete'
      )
      expect(
        reviewed.ok &&
          reviewed.value.workItems[0].timeline.find((entry) => entry.type === 'check_successful')
      ).toMatchObject({ payload: { checkId, stdout: 'checked', outcome: 'pass' } })
      expect(await service.request({ action: 'rerunChecks', conversationId })).toMatchObject({
        ok: true
      })
      const rerun = await persistence.load()
      expect(
        rerun.ok &&
          rerun.value.workItems[0].timeline.filter(({ type }) => type === 'checks_started')
      ).toHaveLength(2)
      expect(reviewed.ok && reviewed.value.conversations[0].turns[0].messages[0].content).toContain(
        'Implement the approved Implementation Plan'
      )
      expect(reviewed.ok && reviewed.value.conversations[0].turns[0].activities).toEqual([])
      expect(
        reviewed.ok && reviewed.value.conversations[0].turns.map(({ promptOrigin }) => promptOrigin)
      ).toEqual(['injected', 'injected', 'injected', 'user'])
      expect(reviewed.ok && reviewed.value.conversations[0].turns[3].messages.at(-1)?.content).toBe(
        'Hello world'
      )
      expect(releases).toBe(3)
      expect(
        events.some(
          ({ conversation }) =>
            conversation.turns.at(-1)?.runId === started.conversation?.implementationRun?.id
        )
      ).toBe(true)
      expect(await start()).toEqual({ ok: false, error: 'Implementation is already complete.' })
      expect(claims).toBe(3)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(workspace, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('promotes once with immutable provenance and accepts Planning without starting a Run', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-promotion-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-promotion-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    await executeFile('git', ['init'], { cwd: repository })
    await writeFile(join(repository, 'dirty.txt'), 'dirty')
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: [
          {
            id: projectId,
            name: 'Project',
            description: '',
            color: 'theme',
            repositoryLocation: repository
          }
        ]
      }
    }))
    const { child, events } = createFixture(repository, projectId)
    const service = new ConversationService(
      async () => repository,
      async () => ({ process: child }),
      (event) => events.push(event),
      persistence
    )

    try {
      await service.load()
      const sent = await service.request({ action: 'send', projectId, prompt: 'Build the thing' })
      expect(sent.ok).toBe(true)
      if (!sent.ok || !sent.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const turnId = events.at(-1)!.conversation.turns[0].id
      const beforePromotion = await persistence.load()
      expect(beforePromotion.ok && beforePromotion.value.workItems).toEqual([])

      const promoted = await service.request({
        action: 'promote',
        conversationId: sent.conversation.id,
        turnId
      })
      expect(promoted.ok && promoted.conversation?.workItemId).toBeTruthy()
      expect(
        await service.request({
          action: 'promote',
          conversationId: sent.conversation.id,
          turnId
        })
      ).toEqual({ ok: false, error: 'Conversation is already bound to a Work Item.' })

      const accepted = await service.request({
        action: 'acceptPlanning',
        conversationId: sent.conversation.id,
        proposalId: events
          .at(-1)!
          .conversation.turns.at(-1)!
          .messages.find(({ role }) => role === 'assistant')!.id
      })
      expect(accepted.ok).toBe(true)
      await service.request({ action: 'delete', conversationId: sent.conversation.id })
      const state = await persistence.load()
      expect(state.ok).toBe(true)
      if (!state.ok) return
      expect(state.value.workItems[0]).toMatchObject({
        name: 'Build the thing',
        description: '## Objective\n\nBuild the thing\n\n## Design\n\nHello world',
        promotion: {
          sourceConversationId: sent.conversation.id,
          dirtyFiles: ['?? dirty.txt'],
          planningResult: { content: 'Hello world', acceptedAt: null }
        },
        timeline: [
          { type: 'work_item_created' },
          { type: 'implementation_plan_accepted', payload: { content: 'Hello world', version: 1 } }
        ]
      })
      expect(state.value.conversations).toEqual([])
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('discovers enabled skills by Project repository, refreshes invalidation, and invokes natively', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-skills-'))
    const projectId = crypto.randomUUID()
    const { child, events, service, skillEvents } = createFixture(repository, projectId)

    try {
      const listed = await service.request({ action: 'listSkills', projectId })
      expect(listed).toEqual({
        ok: true,
        conversation: null,
        skills: [{ name: 'review', description: 'Review the current change 1' }]
      })
      await waitFor(() => skillEvents.at(-1)?.skills[0]?.description.endsWith('2') === true)

      const created = await service.request({
        action: 'send',
        projectId,
        prompt: '$review selected'
      })
      expect(created.ok).toBe(true)
      await waitFor(() => events.at(-1)?.conversation?.status === 'completed')

      expect(
        conversationRequestSchema.safeParse({
          action: 'send',
          projectId,
          prompt: '$disabled selected',
          skillName: 'disabled'
        }).success
      ).toBe(false)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('retains validated Model Target selection and rejects unavailable choices', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-target-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-target-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    const { child, events } = createFixture(repository, projectId)
    const targets = [
      {
        providerId: 'codex' as const,
        modelId: 'configured-model',
        name: 'Configured model',
        efforts: ['low', 'high'],
        defaultEffort: 'high'
      }
    ]
    const service = new ConversationService(
      async () => repository,
      async (_signal, selected) => ({
        process: child,
        model: selected?.modelId,
        effort: selected?.effort ?? undefined
      }),
      (event) => events.push(event),
      persistence,
      () => targets
    )

    try {
      await service.load()
      const created = await service.request({
        action: 'send',
        projectId,
        prompt: 'selected',
        target: { providerId: 'codex', modelId: 'configured-model', effort: 'high' }
      })
      expect(created).toMatchObject({
        ok: true,
        conversation: {
          target: { providerId: 'codex', modelId: 'configured-model', effort: 'high' }
        }
      })
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(
        await service.request({
          action: 'selectTarget',
          conversationId: created.conversation.id,
          target: { providerId: 'codex', modelId: 'missing-model', effort: null }
        })
      ).toEqual({ ok: false, error: 'Choose an available Model Target.' })
      expect(
        await service.request({
          action: 'selectTarget',
          conversationId: created.conversation.id,
          target: { providerId: 'codex', modelId: 'configured-model', effort: 'ultra' }
        })
      ).toEqual({ ok: false, error: 'Choose a supported reasoning effort.' })

      const restarted = new ConversationService(
        async () => repository,
        async () => ({ process: child }),
        () => {},
        persistence,
        () => targets
      )
      await restarted.load()
      expect(
        await restarted.request({ action: 'read', conversationId: created.conversation.id })
      ).toMatchObject({
        ok: true,
        conversation: {
          target: { providerId: 'codex', modelId: 'configured-model', effort: 'high' }
        }
      })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('blocks Send before creating a Turn when the retained target is unavailable', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-unavailable-target-'))
    const projectId = crypto.randomUUID()
    const { child, events } = createFixture(repository, projectId)
    let available = true
    let connections = 0
    const target = {
      providerId: 'ollama' as const,
      modelId: 'qwen',
      name: 'Qwen',
      efforts: null,
      defaultEffort: null
    }
    const service = new ConversationService(
      async () => repository,
      async () => {
        connections++
        return { process: child }
      },
      (event) => events.push(event),
      undefined,
      () => (available ? [target] : [])
    )

    try {
      const created = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(created.conversation.target).toEqual({
        providerId: 'ollama',
        modelId: 'qwen',
        effort: null
      })

      available = false
      expect(
        await service.request({
          action: 'send',
          conversationId: created.conversation.id,
          prompt: 'must not run'
        })
      ).toEqual({
        ok: false,
        error: 'The selected Model Target is unavailable. Retry or choose another target.'
      })
      const read = await service.request({
        action: 'read',
        conversationId: created.conversation.id
      })
      expect(read.ok && read.conversation?.turns).toHaveLength(1)
      expect(connections).toBe(1)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('separates agent messages into paragraphs while keeping their streamed chunks together', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-paragraphs-'))
    const { child, events, service } = createFixture(repository)
    try {
      const reply = await service.request({
        action: 'send',
        projectId: crypto.randomUUID(),
        prompt: 'paragraphs'
      })
      expect(reply.ok).toBe(true)
      if (!reply.ok || !reply.conversation) throw new Error('Conversation did not start.')
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      const turn = events.at(-1)!.conversation.turns[0]
      expect(turn.assistantText).toBe('Hello world\n\nAnother message.')
      expect(turn.messages.find(({ role }) => role === 'assistant')?.content).toBe(
        turn.assistantText
      )
      await service.request({
        action: 'send',
        conversationId: reply.conversation.id,
        prompt: 'immediate'
      })
      await waitFor(
        () =>
          events.at(-1)?.conversation.turns.length === 2 &&
          events.at(-1)?.conversation.status === 'completed'
      )
      expect(events.at(-1)!.conversation.turns[1].assistantText).toBe('Hello world')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('starts, resumes, streams, rejects overlap, and interrupts with partial output', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = createFixture(repository, projectId)

    try {
      const first = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(first.ok).toBe(true)
      if (!first.ok || !first.conversation) return
      const conversationId = first.conversation.id
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'completed')
      expect(events.at(-1)?.conversation.turns[0].assistantText).toBe('Hello world')

      const second = service.request({ action: 'send', conversationId, prompt: 'stop' })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')
      const overlapping = await service.request({ action: 'send', conversationId, prompt: 'third' })
      expect(overlapping).toEqual({ ok: false, error: 'A Conversation Turn is already active.' })
      await service.request({ action: 'stop', conversationId })
      await second
      expect(events.at(-1)?.conversation.turns.at(-1)).toMatchObject({
        prompt: 'stop',
        assistantText: 'Partial',
        status: 'interrupted'
      })

      await service.request({ action: 'send', conversationId, prompt: 'oversized' })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'failed')
      const oversized = events.at(-1)?.conversation.turns.at(-1)
      expect(oversized).toMatchObject({
        error: 'Assistant output exceeded the maximum length.',
        status: 'failed'
      })
      expect(oversized?.assistantText).toHaveLength(1_000_000)
      expect(child.running).toBe(true)
      expect((await service.request({ action: 'read', projectId })).ok).toBe(true)
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('streams different Conversations concurrently and interrupts both on Agent Runtime loss', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-concurrent-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = createFixture(repository, projectId)

    try {
      const first = await service.request({ action: 'send', projectId, prompt: 'stop' })
      const second = await service.request({ action: 'send', projectId, prompt: 'stop' })
      expect(first.ok && second.ok).toBe(true)
      if (!first.ok || !first.conversation || !second.ok || !second.conversation) return
      expect(first.conversation.id).not.toBe(second.conversation.id)
      await waitFor(
        () =>
          new Set(
            events
              .filter(
                ({ conversation }) =>
                  conversation.turns.at(-1)?.assistantText === 'Partial' &&
                  conversation.status === 'active'
              )
              .map(({ conversation }) => conversation.id)
          ).size === 2
      )

      await child.stop()
      await service.flush()

      for (const conversationId of [first.conversation.id, second.conversation.id]) {
        expect(await service.request({ action: 'read', conversationId })).toMatchObject({
          ok: true,
          conversation: {
            status: 'interrupted',
            turns: [{ assistantText: 'Partial', status: 'interrupted' }]
          }
        })
      }
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('rejects a stale approval callback without adding it to a new Turn', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-stale-callback-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = createFixture(repository, projectId)

    try {
      const created = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')

      await service.request({
        action: 'send',
        conversationId: created.conversation.id,
        prompt: 'stale callback'
      })
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'completed')
      expect(events.at(-1)?.conversation.turns.at(-1)?.activities).toEqual([])
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('retries connection setup once before execution without creating another Turn', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-safe-retry-'))
    const projectId = crypto.randomUUID()
    const { child, events } = createFixture(repository, projectId)
    let connections = 0
    const service = new ConversationService(
      async () => repository,
      async () => {
        connections++
        if (connections === 1) throw new Error('Temporary connection failure.')
        return { process: child }
      },
      (event) => events.push(event)
    )

    try {
      const reply = await service.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(reply.ok).toBe(true)
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(connections).toBe(2)
      expect(events.at(-1)?.conversation.turns).toHaveLength(1)
      expect(events.at(-1)?.conversation.turns[0].assistantText).toBe('Hello world')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('retains validated activity and runtime reasoning summaries', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-activity-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = createFixture(repository, projectId)

    try {
      await service.request({ action: 'send', projectId, prompt: 'activity' })
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(events.at(-1)?.conversation.turns[0].activities).toMatchObject([
        {
          providerItemId: 'command',
          type: 'command',
          status: 'completed',
          title: 'pnpm test',
          detail: 'passing\n'
        },
        {
          providerItemId: 'change',
          type: 'fileChange',
          status: 'declined',
          title: 'File change',
          detail: 'src/a.ts (update)\n+safe'
        },
        {
          providerItemId: 'reasoning',
          type: 'reasoning',
          status: 'completed',
          title: 'Reasoning summary',
          detail: 'Checked the public seam.'
        },
        {
          providerItemId: 'orphan',
          type: 'tool',
          status: 'inProgress',
          title: 'docs: search'
        },
        {
          type: 'failure',
          status: 'inProgress',
          title: 'Runtime retry',
          detail: 'Retrying connection'
        },
        {
          type: 'failure',
          status: 'failed',
          title: 'Runtime failure',
          detail: 'Tool warning'
        }
      ])
      expect(JSON.stringify(events.at(-1)?.conversation)).not.toContain('hidden')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('allows read-only external calls and declines side effects even when invoked by a skill', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-external-tools-'))
    const projectId = crypto.randomUUID()
    const { child, events, service } = createFixture(repository, projectId)

    try {
      const sent = await service.request({
        action: 'send',
        projectId,
        prompt: '$review external tools'
      })
      expect(sent.ok).toBe(true)
      if (!sent.ok || !sent.conversation) return
      await waitFor(
        () => events.at(-1)?.conversation.turns[0].activities.at(-1)?.status === 'pending'
      )
      const elicitation = events.at(-1)?.conversation.turns[0].activities.at(-1)
      expect(
        await service.request({
          action: 'respondToElicitation',
          conversationId: sent.conversation.id,
          activityId: elicitation?.id ?? crypto.randomUUID(),
          response: { action: 'accept', content: { topic: 'unsafe' } }
        })
      ).toEqual({ ok: false, error: 'Elicitation response is invalid.' })
      expect(
        await service.request({
          action: 'respondToElicitation',
          conversationId: sent.conversation.id,
          activityId: elicitation?.id ?? crypto.randomUUID(),
          response: { action: 'accept', content: { topic: 'policy' } }
        })
      ).toMatchObject({ ok: true })
      await waitFor(() => events.at(-1)?.conversation.status === 'completed')
      expect(events.at(-1)?.conversation.turns[0].activities).toMatchObject([
        {
          providerItemId: 'read-call',
          type: 'tool',
          status: 'completed',
          title: 'docs: search',
          detail: '{\n  "query": "policy"\n}\nSearching\n{\n  "content": "Found"\n}'
        },
        {
          providerItemId: 'app-approval',
          type: 'userInput',
          status: 'declined',
          title: 'External tool request declined'
        },
        {
          providerItemId: 'mcp-approval',
          type: 'userInput',
          status: 'declined',
          title: 'External tool elicitation declined',
          detail: 'Approve mutation'
        },
        {
          providerItemId: 'mcp-elicitation',
          type: 'userInput',
          status: 'completed',
          title: 'External tool input requested',
          detail: 'Choose topic'
        }
      ])

      const second = await service.request({
        action: 'send',
        conversationId: sent.conversation.id,
        prompt: '$review external tools'
      })
      expect(second.ok).toBe(true)
      await waitFor(
        () => events.at(-1)?.conversation.turns.at(-1)?.activities.at(-1)?.status === 'pending'
      )
      await service.request({ action: 'stop', conversationId: sent.conversation.id })
      expect(events.at(-1)?.conversation.turns.at(-1)?.activities.at(-1)?.status).toBe('declined')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })

  test('persists history and restores projections, cursors, and deletion rules', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    const { child, events } = createFixture(repository, projectId)
    const savedService = new ConversationService(
      async () => repository,
      async () => ({ process: child }),
      (event) => events.push(event),
      persistence
    )

    try {
      expect((await savedService.load()).ok).toBe(true)
      const sent = await savedService.request({
        action: 'send',
        projectId,
        prompt: 'immediate',
        attachments: [{ name: 'diagram.png', mimeType: 'image/png', data: 'YQ==' }]
      })
      expect(sent.ok).toBe(true)
      if (!sent.ok || !sent.conversation) return
      const conversationId = sent.conversation.id
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.status === 'completed')
      await savedService.request({ action: 'rename', conversationId, title: 'Renamed' })

      const restartedEvents: ConversationEvent[] = []
      const restarted = new ConversationService(
        async () => repository,
        async () => ({ process: child }),
        (event) => restartedEvents.push(event),
        persistence
      )
      expect((await restarted.load()).ok).toBe(true)
      const restored = await restarted.request({ action: 'read', conversationId })
      expect(restored).toMatchObject({
        ok: true,
        conversation: {
          id: conversationId,
          title: 'Renamed',
          provider: { threadId: 'provider-thread', turnId: 'provider-turn-1' },
          turns: [
            {
              prompt: 'immediate',
              attachmentNames: ['diagram.png'],
              assistantText: 'Hello world',
              status: 'completed',
              messages: [
                { role: 'user', content: 'immediate' },
                { role: 'assistant', content: 'Hello world' }
              ]
            }
          ]
        }
      })
      const turnId = restored.ok ? restored.conversation?.turns[0]?.id : undefined
      expect(turnId).toBeDefined()
      if (!turnId) return
      expect(
        await restarted.request({ action: 'readAttachment', conversationId, turnId, index: 0 })
      ).toMatchObject({
        ok: true,
        attachment: { name: 'diagram.png', mimeType: 'image/png', data: 'YQ==' }
      })

      const second = await restarted.request({ action: 'send', projectId, prompt: 'immediate' })
      expect(second.ok).toBe(true)
      if (!second.ok || !second.conversation) return
      await waitFor(
        () =>
          restartedEvents.at(-1)?.conversation.id === second.conversation?.id &&
          restartedEvents.at(-1)?.conversation.status === 'completed'
      )
      const history = await restarted.request({ action: 'list', projectId })
      expect(history.ok && history.conversations?.map(({ id }) => id)).toEqual([
        second.conversation.id,
        conversationId
      ])
      expect(
        await restarted.request({ action: 'delete', conversationId: second.conversation.id })
      ).toMatchObject({ ok: true, conversation: null })
      const activeSend = restarted.request({
        action: 'send',
        conversationId,
        prompt: 'stop'
      })
      await waitFor(
        () => restartedEvents.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial'
      )
      expect(await restarted.request({ action: 'delete', conversationId })).toEqual({
        ok: false,
        error: 'Active Conversations cannot be deleted.'
      })
      await restarted.request({ action: 'stop', conversationId })
      await activeSend
      expect(await restarted.request({ action: 'delete', conversationId })).toMatchObject({
        ok: true,
        conversation: null
      })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('recovers an active persisted turn as interrupted with its provider cursor', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-recovery-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-recovery-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    const { child, events } = createFixture(repository, projectId)
    const savedService = new ConversationService(
      async () => repository,
      async () => ({ process: child }),
      (event) => events.push(event),
      persistence
    )

    try {
      await savedService.load()
      const created = await savedService.request({ action: 'send', projectId, prompt: 'stop' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')

      const restarted = new ConversationService(
        async () => repository,
        async () => ({ process: child }),
        () => {},
        persistence
      )
      expect((await restarted.load()).ok).toBe(true)
      expect(
        await restarted.request({ action: 'read', conversationId: created.conversation.id })
      ).toMatchObject({
        ok: true,
        conversation: {
          provider: { threadId: 'provider-thread', turnId: 'provider-turn-1' },
          status: 'interrupted',
          error: 'Conversation Turn interrupted by application restart.',
          turns: [{ status: 'interrupted' }]
        }
      })

      await savedService.request({ action: 'stop', conversationId: created.conversation.id })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('flushes partial output and interrupted state after Agent Runtime shutdown', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-conversation-shutdown-repository-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-conversation-shutdown-state-'))
    const projectId = crypto.randomUUID()
    const persistence = new PersistenceService(userData)
    const { child, events } = createFixture(repository, projectId)
    const service = new ConversationService(
      async () => repository,
      async () => ({ process: child }),
      (event) => events.push(event),
      persistence
    )

    try {
      await service.load()
      const created = await service.request({ action: 'send', projectId, prompt: 'stop' })
      expect(created.ok).toBe(true)
      if (!created.ok || !created.conversation) return
      await waitFor(() => events.at(-1)?.conversation.turns.at(-1)?.assistantText === 'Partial')

      await child.stop()
      await service.flush()

      const restarted = new ConversationService(
        async () => repository,
        async () => ({ process: child }),
        () => {},
        persistence
      )
      await restarted.load()
      expect(
        await restarted.request({ action: 'read', conversationId: created.conversation.id })
      ).toMatchObject({
        ok: true,
        conversation: {
          status: 'interrupted',
          turns: [{ assistantText: 'Partial', status: 'interrupted' }]
        }
      })
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })

  test('rejects renderer authority and malformed provider messages', async () => {
    const projectId = crypto.randomUUID()
    expect(
      conversationRequestSchema.safeParse({ action: 'send', projectId, prompt: 'x', cwd: tmpdir() })
        .success
    ).toBe(false)
    expect(
      conversationRequestSchema.safeParse({
        action: 'send',
        projectId,
        prompt: 'x',
        sandbox: 'workspace-write'
      }).success
    ).toBe(false)
    expect(conversationRequestSchema.safeParse({ action: 'exec', command: 'whoami' }).success).toBe(
      false
    )
    expect(conversationRequestSchema.safeParse({ action: 'new', projectId }).success).toBe(false)

    const repository = await mkdtemp(join(tmpdir(), 'cubit-malformed-'))
    const { child, events, service } = createFixture(repository)
    try {
      await service.request({ action: 'send', projectId, prompt: 'malformed' })
      await waitFor(() => !child.running)
      expect(events.at(-1)?.conversation.turns.at(-1)?.status).toBe('interrupted')
    } finally {
      await child.stop()
      await rm(repository, { recursive: true, force: true })
    }
  })
})

test('long command titles cannot poison conversation state, stopping or shutdown', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-long-command-'))
  const { child, service, events } = createFixture(repository)
  try {
    const started = await service.request({
      action: 'send',
      projectId: crypto.randomUUID(),
      prompt: 'long command HOLD'
    })
    if (!started.ok || !started.conversation) throw new Error('Conversation did not start.')
    const conversationId = started.conversation.id
    await waitFor(() => events.at(-1)?.conversation.turns[0].activities[0]?.status === 'completed')
    expect(events.at(-1)?.conversation.turns[0].activities[0].title).toHaveLength(500)
    const stopped = await service.request({ action: 'stop', conversationId })
    expect(stopped.ok && stopped.conversation?.status).toBe('interrupted')
    expect(
      (await service.request({ action: 'send', conversationId, prompt: 'long command' })).ok
    ).toBe(true)
    await waitFor(() => events.at(-1)?.conversation.status === 'completed')
    expect(events.at(-1)?.conversation.turns.at(-1)?.assistantText).toBe(
      'What should the initial tab be called?'
    )
    await service.flush()
    expect(child.running).toBe(true)
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('a failed terminal save still releases completion waiters', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-terminal-save-'))
  const { child } = createFixture(repository)
  const conversation = new CodexConversation(crypto.randomUUID(), (state) => {
    if (state.status === 'completed') throw new Error('Disk unavailable.')
  })
  try {
    await conversation
      .send('long command', repository, async () => ({ process: child }))
      .catch(() => undefined)
    expect(
      await Promise.race([
        conversation.whenFinished().then(() => true),
        delay(500).then(() => false)
      ])
    ).toBe(true)
    await conversation.send('stop', repository, async () => ({ process: child }))
    await conversation.stop()
    expect(conversation.projection().status).toBe('interrupted')
    await conversation.flush()
  } finally {
    await child.stop()
    await rm(repository, { recursive: true, force: true })
  }
})

test('deleting a Work Item removes its bound conversation and attachments without affecting other conversations', async () => {
  const repository = await mkdtemp(join(tmpdir(), 'cubit-delete-bound-'))
  const userData = await mkdtemp(join(tmpdir(), 'cubit-delete-bound-state-'))
  const persistence = new PersistenceService(userData)
  const projects = new ProjectService(persistence)
  const { child, events } = createFixture(repository)
  const projectId = crypto.randomUUID()
  const workItemId = crypto.randomUUID()
  const target = { providerId: 'codex', modelId: 'test-model', effort: null } as const
  const conversations = new ConversationService(
    async () => repository,
    async () => ({ process: child }),
    (event) => events.push(event),
    persistence,
    () => [{ ...target, name: 'Test model', efforts: null, defaultEffort: null }]
  )
  projects.setWorkItemDeleted((id) => conversations.deleteWorkItem(id))
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: [
        {
          id: projectId,
          name: 'Project',
          description: '',
          color: 'theme',
          repositoryLocation: repository,
          checks: []
        }
      ],
      workItems: [
        workItemSchema.parse({
          id: workItemId,
          projectId,
          name: 'Planning item',
          description: 'Plan this.',
          assistanceMode: true,
          ordering: 0,
          timeline: [
            createWorkItemTimelineEntry({
              type: 'planning_requested',
              description: 'Requested.',
              payload: { estimateTarget: target, planningTarget: target }
            })
          ]
        })
      ]
    }
  }))
  try {
    const bound = await conversations.request({ action: 'bindWorkItem', workItemId })
    if (!bound.ok || !bound.conversation) throw new Error('Conversation was not bound.')
    const conversationId = bound.conversation.id
    expect(await projects.request({ action: 'deleteWorkItem', workItemId })).toMatchObject({
      ok: false
    })
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => ({
          ...item,
          timeline: [
            ...item.timeline,
            createWorkItemTimelineEntry({
              type: 'planning_started',
              description: 'Estimated.',
              payload: {
                difficulty: 'easy',
                rationale: 'Small change.',
                modelCategory: 'balanced',
                reasoningEffort: 'low',
                uncertainty: 'low',
                missingContext: '',
                executionLimits: { wallClockMinutes: 30 }
              }
            })
          ]
        }))
      }
    }))
    expect(
      (await conversations.request({ action: 'send', conversationId, prompt: 'stop' })).ok
    ).toBe(true)
    expect(await projects.request({ action: 'deleteWorkItem', workItemId })).toMatchObject({
      ok: false
    })
    expect((await conversations.request({ action: 'stop', conversationId })).ok).toBe(true)
    const unrelated = await conversations.request({
      action: 'send',
      projectId,
      prompt: 'immediate'
    })
    if (!unrelated.ok || !unrelated.conversation)
      throw new Error('Unrelated conversation did not start.')
    await waitFor(() => events.at(-1)?.conversation.status === 'completed')
    await persistence.saveAttachments(conversationId, crypto.randomUUID(), [
      { name: 'note.txt', mimeType: 'text/plain', data: 'YQ==' }
    ])
    const beforeDeletion = await persistence.load()
    if (!beforeDeletion.ok) throw new Error('State could not be read.')
    const orphan = beforeDeletion.value.conversations.find(({ id }) => id === conversationId)!
    expect((await projects.request({ action: 'deleteWorkItem', workItemId })).ok).toBe(true)
    expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
      ok: true,
      conversation: null
    })
    const listed = await conversations.request({ action: 'list', projectId })
    expect(listed.ok && listed.conversations?.map(({ id }) => id)).toEqual([
      unrelated.conversation.id
    ])
    const saved = await persistence.load()
    expect(saved.ok && saved.value.conversations.map(({ id }) => id)).toEqual([
      unrelated.conversation.id
    ])
    expect(saved.ok && saved.value.workItems).toEqual([])
    await waitFor(() => !existsSync(join(userData, 'attachments', conversationId)))
    expect(
      (await conversations.request({ action: 'send', conversationId, prompt: 'Do not resurrect' }))
        .ok
    ).toBe(false)
    await persistence.update((state) => ({
      ok: true,
      value: { ...state, conversations: [...state.conversations, orphan] }
    }))
    expect((await conversations.load()).ok).toBe(true)
    expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
      ok: true,
      conversation: null
    })
    const repaired = await persistence.load()
    expect(repaired.ok && repaired.value.conversations.map(({ id }) => id)).toEqual([
      unrelated.conversation.id
    ])
  } finally {
    await child.stop()
    await conversations.flush()
    await rm(repository, { recursive: true, force: true })
    await rm(userData, { recursive: true, force: true })
  }
})

describe('conversational planning', () => {
  test('starts explicitly, estimates before conversation, versions revised plans, and keeps implementation idle', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'cubit-planning-'))
    const userData = await mkdtemp(join(tmpdir(), 'cubit-planning-state-'))
    const projectId = crypto.randomUUID()
    const workItemId = crypto.randomUUID()
    const target = { providerId: 'codex', modelId: 'planning-model', effort: 'high' } as const
    const estimateTarget = { ...target, modelId: 'estimate-model', effort: 'low' }
    const persistence = new PersistenceService(userData)
    const { child, events } = createFixture(repository)
    let releaseEstimate!: () => void
    const estimateGate = new Promise<void>((resolve) => {
      releaseEstimate = resolve
    })
    let estimates = 0
    let claimed: string | null = null
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: [
          {
            id: projectId,
            name: 'Project',
            description: '',
            color: 'theme',
            repositoryLocation: repository,
            checks: []
          }
        ],
        workItems: [
          workItemSchema.parse({
            id: workItemId,
            projectId,
            name: 'Plan this',
            description: 'Clarify and plan this task.',
            assistanceMode: true,
            ordering: 0,
            timeline: [
              createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
            ]
          })
        ]
      }
    }))
    const service = new ConversationService(
      async () => repository,
      async () => ({ process: child }),
      (event) => events.push(event),
      persistence,
      () => [
        { ...target, name: 'Planning model', efforts: ['high', 'low'], defaultEffort: 'high' },
        {
          ...estimateTarget,
          name: 'Estimate model',
          efforts: ['high', 'low'],
          defaultEffort: 'low'
        }
      ],
      () => target,
      undefined,
      (id) => {
        if (claimed) throw new Error('An Agent Run is already active.')
        claimed = id
      },
      (id) => {
        if (claimed === id) claimed = null
      },
      undefined,
      undefined,
      async (input, signal) => {
        estimates++
        expect(input.target).toEqual(estimateTarget)
        await estimateGate
        signal.throwIfAborted()
        return {
          difficulty: 'easy',
          rationale: 'Small scoped change.',
          modelCategory: 'balanced',
          reasoningEffort: 'low',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 30 }
        }
      }
    )
    const readState = async (): Promise<ReturnType<typeof workItemSchema.parse>> => {
      const state = await persistence.load()
      if (!state.ok) throw new Error(state.error.message)
      return state.value.workItems[0]
    }
    try {
      await service.load()
      const bound = await service.request({ action: 'bindWorkItem', workItemId })
      expect(bound.ok && bound.conversation?.turns).toEqual([])
      expect(estimates).toBe(0)
      if (bound.ok && bound.conversation)
        expect(
          (
            await service.request({
              action: 'send',
              conversationId: bound.conversation.id,
              prompt: 'Start implicitly'
            })
          ).ok
        ).toBe(false)
      expect((await readState()).timeline.map(({ type }) => type)).toEqual(['work_item_created'])
      expect(
        (
          await service.request({
            action: 'startPlanning',
            workItemId,
            estimateTarget: { ...estimateTarget, effort: 'invalid' },
            planningTarget: target
          })
        ).ok
      ).toBe(false)
      expect(estimates).toBe(0)
      const started = await service.request({
        action: 'startPlanning',
        workItemId,
        estimateTarget,
        planningTarget: target
      })
      if (!started.ok || !started.conversation) throw new Error('Planning did not start.')
      const conversationId = started.conversation.id
      await waitFor(() => estimates === 1)
      expect(isPlanningEstimatePending(await readState())).toBe(true)
      expect(started.conversation.turns).toHaveLength(0)
      expect(
        (
          await service.request({
            action: 'startPlanning',
            workItemId,
            estimateTarget,
            planningTarget: target
          })
        ).ok
      ).toBe(false)
      releaseEstimate()
      await waitFor(() => events.at(-1)?.conversation.status === 'completed' && claimed === null)
      const initial = events.at(-1)!.conversation
      expect(initial.turns[0].promptOrigin).toBe('injected')
      expect(initial.turns[0].prompt).toContain('Clarify and plan this task.')
      expect(initial.target).toEqual(target)
      expect((await readState()).timeline.map(({ type }) => type)).toEqual([
        'work_item_created',
        'planning_requested',
        'planning_started'
      ])
      expect(getPlanningProposal(initial, await readState())).toBeNull()
      expect(
        (await service.request({ action: 'send', conversationId, prompt: 'long command HOLD' })).ok
      ).toBe(true)
      await waitFor(
        () => events.at(-1)?.conversation.turns.at(-1)?.activities[0]?.status === 'completed'
      )
      const interrupted = await service.request({ action: 'stop', conversationId })
      expect(interrupted.ok && interrupted.conversation?.status).toBe('interrupted')
      expect((await readState()).timeline.at(-1)?.type).toBe('planning_failed')
      expect(estimates).toBe(1)
      const plan = implementationPlanSections
        .map((heading) => `## ${heading}\n\nConcrete ${heading} content.`)
        .join('\n\n')
      const sendPlan = async (
        content: string,
        confirmation = 'I have created the implementation plan.'
      ): Promise<string> => {
        const before = events.at(-1)!.conversation.turns.length
        const sent = await service.request({
          action: 'send',
          conversationId,
          prompt: `PLAN_RESPONSE:${confirmation ? confirmation + '\n\n' : ''}${content}`,
          permission: 'allowAll'
        })
        expect(sent.ok).toBe(true)
        await waitFor(
          () =>
            events.at(-1)!.conversation.turns.length > before &&
            events.at(-1)?.conversation.status === 'completed'
        )
        const turn = events.at(-1)!.conversation.turns.at(-1)!
        expect(turn.implementationPlan).toBe(content)
        expect(turn.assistantText).toBe(confirmation || 'Implementation plan created.')
        expect(turn.messages.find(({ role }) => role === 'assistant')?.content).not.toContain(
          '## Scope'
        )
        const persisted = await persistence.load()
        expect(
          persisted.ok && persisted.value.conversations[0].turns.at(-1)?.implementationPlan
        ).toBe(content)
        return turn.id
      }
      const proposalId = await sendPlan(plan, '')
      expect(estimates).toBe(1)
      expect(
        (await service.request({ action: 'acceptPlanning', conversationId, proposalId: 'stale' }))
          .ok
      ).toBe(false)
      const decisions = await Promise.all([
        service.request({ action: 'acceptPlanning', conversationId, proposalId }),
        service.request({ action: 'acceptPlanning', conversationId, proposalId })
      ])
      expect(decisions.filter(({ ok }) => ok)).toHaveLength(1)
      expect(getWorkItemLifecycle((await readState()).timeline)).toBe('planning_completed')
      const afterAcceptance = await service.request({ action: 'read', conversationId })
      expect(afterAcceptance.ok && afterAcceptance.planningAccepted).toBe(true)
      expect(getSavedPlans(await readState()).map(({ content }) => content)).toEqual([plan])
      const repeatedId = await sendPlan(plan)
      expect(
        (
          await service.request({
            action: 'acceptPlanning',
            conversationId,
            proposalId: repeatedId
          })
        ).ok
      ).toBe(false)
      const revised = `${plan}\n\nRevised assumptions.`
      const revisedId = await sendPlan(revised)
      expect(
        (await service.request({ action: 'acceptPlanning', conversationId, proposalId: revisedId }))
          .ok
      ).toBe(true)
      expect(getSavedPlans(await readState()).map(({ version }) => version)).toEqual([1, 2])
      expect((await readState()).implementationRuns).toEqual([])
      expect(
        (await readState()).timeline.some(({ type }) => type === 'implementation_started')
      ).toBe(false)
      const restored = new ConversationService(
        async () => repository,
        async () => ({ process: child }),
        () => {},
        persistence
      )
      await restored.load()
      const restoredReply = await restored.request({ action: 'read', conversationId })
      expect(restoredReply.ok).toBe(true)
      expect(restoredReply.ok && restoredReply.conversation?.turns.at(-1)?.implementationPlan).toBe(
        revised
      )
      expect(getSavedPlans(await readState())).toHaveLength(2)
    } finally {
      releaseEstimate()
      await service.flush()
      await child.stop()
      await rm(repository, { recursive: true, force: true })
      await rm(userData, { recursive: true, force: true })
    }
  })
})

test('planning cancellation, estimate errors and restart recovery never start the conversation automatically', async () => {
  const userData = await mkdtemp(join(tmpdir(), 'cubit-planning-interruption-'))
  const projectId = crypto.randomUUID()
  const workItemId = crypto.randomUUID()
  const target = { providerId: 'codex', modelId: 'planner', effort: null } as const
  const persistence = new PersistenceService(userData)
  const events: ConversationEvent[] = []
  let estimates = 0
  let connections = 0
  let released = 0
  let retryChild: OwnedProcess | undefined
  await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      projects: [
        {
          id: projectId,
          name: 'Project',
          description: '',
          color: 'theme',
          repositoryLocation: process.cwd(),
          checks: []
        }
      ],
      workItems: [
        workItemSchema.parse({
          id: workItemId,
          projectId,
          name: 'Work',
          description: '',
          assistanceMode: true,
          ordering: 0,
          timeline: [
            createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })
          ]
        })
      ]
    }
  }))
  const service = new ConversationService(
    async () => process.cwd(),
    async () => {
      connections++
      if (retryChild) return { process: retryChild }
      throw new Error('Must not connect.')
    },
    (event) => events.push(event),
    persistence,
    () => [{ ...target, name: 'Planner', efforts: null, defaultEffort: null }],
    () => target,
    undefined,
    () => {},
    () => {
      released++
    },
    undefined,
    undefined,
    async (_input, signal) => {
      estimates++
      if (estimates === 3)
        return {
          difficulty: 'easy',
          rationale: 'Scoped change.',
          modelCategory: 'balanced',
          reasoningEffort: 'low',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 30 }
        }
      if (estimates > 1) throw new Error('Estimate provider unavailable.')
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true })
      )
      throw new Error('Cancelled')
    }
  )
  const item = async (): Promise<ReturnType<typeof workItemSchema.parse>> => {
    const state = await persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    return state.value.workItems[0]
  }
  try {
    await service.load()
    const reply = await service.request({
      action: 'startPlanning',
      workItemId,
      estimateTarget: target,
      planningTarget: target
    })
    if (!reply.ok || !reply.conversation) throw new Error('Planning did not start.')
    await waitFor(() => estimates === 1)
    expect(
      (await service.request({ action: 'stop', conversationId: reply.conversation.id })).ok
    ).toBe(true)
    await waitFor(() => released === 1)
    expect(isPlanningEstimatePending(await item())).toBe(false)
    expect((await item()).timeline.at(-1)).toMatchObject({
      type: 'planning_failed',
      payload: { message: 'Planning was cancelled.' }
    })
    expect(
      (
        await service.request({
          action: 'startPlanning',
          workItemId,
          estimateTarget: target,
          planningTarget: target
        })
      ).ok
    ).toBe(true)
    await waitFor(() => released === 2)
    expect((await item()).timeline.at(-1)).toMatchObject({
      type: 'planning_failed',
      payload: { message: 'Estimate provider unavailable.' }
    })
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((workItem) => ({
          ...workItem,
          timeline: [
            ...workItem.timeline,
            createWorkItemTimelineEntry({
              type: 'planning_requested',
              description: 'Requested before restart.',
              payload: { estimateTarget: target, planningTarget: target }
            })
          ]
        }))
      }
    }))
    await service.load()
    expect(isPlanningEstimatePending(await item())).toBe(false)
    expect((await item()).timeline.at(-1)?.type).toBe('planning_failed')
    expect(estimates).toBe(2)
    expect(connections).toBe(0)
    expect(getWorkItemLifecycle((await item()).timeline)).toBe('planning')
    retryChild = createFixture(process.cwd()).child
    const previous = (await item()).timeline.findLast(
      (entry) => entry.type === 'planning_requested'
    )!
    expect(
      (await service.request({ action: 'startPlanning', workItemId, ...previous.payload })).ok
    ).toBe(true)
    expect(isPlanningEstimatePending(await item())).toBe(true)
    await waitFor(() => released === 3)
    expect(estimates).toBe(3)
    expect(connections).toBe(1)
    expect((await item()).timeline.at(-1)?.type).toBe('planning_started')
    expect(events.at(-1)?.conversation.status).toBe('completed')
  } finally {
    await service.flush()
    await retryChild?.stop()
    await rm(userData, { recursive: true, force: true })
  }
})
