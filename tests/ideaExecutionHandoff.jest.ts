import { UserFacingError } from '../src/main/UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import type { ConversationService } from '../src/main/conversations/ConversationService.ts'
import { createConversationService } from './support/conversationService.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { implementationPlanSections } from '../src/shared/implementationPlan.ts'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SkillMethods, skillIdentity } from '../src/main/conversations/SkillMethods.ts'
import { RuntimeConversation } from '../src/main/conversations/RuntimeConversation.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import { emptySkillMethod } from '../src/shared/skillMethods.ts'
import { executionInputSchema } from '../src/shared/executionInput.ts'
import {
  conversationRecordSchema,
  conversationTurnRecordSchema
} from '../src/shared/conversations.ts'

const runtimeScript = String.raw`
const send = value => process.stdout.write(JSON.stringify(value)+'\n');
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const m=JSON.parse(line);
  if(m.method==='plugin/read') return send({id:m.id,error:{code:-32601,message:'Not installed'}});
  if(m.method==='experimentalFeature/list') return send({id:m.id,result:{data:[],nextCursor:null}});
  if(m.method==='skills/list') return send({id:m.id,result:{data:[{cwd:m.params.cwds[0],errors:[],skills:[{name:'plan-method',description:'Planning',scope:'repo',path:require('node:path').join(m.params.cwds[0],'plan-method','SKILL.md'),enabled:true}]}]}});
  if(m.method==='thread/resume') return send({id:m.id,error:{code:-1,message:'Session lost'}});
  if(m.method==='thread/start') return send({id:m.id,result:{thread:{id:'fresh'}}});
  if(m.method==='turn/start') {
    send({id:m.id,result:{turn:{id:'turn',status:'inProgress'}}});
    const params={threadId:'fresh',turnId:'turn'};
    send({method:'item/completed',params:{...params,item:{type:'agentMessage',id:'answer',phase:'final_answer',text:m.params.input.find(i=>i.type==='text').text+'\nNative skills: '+JSON.stringify(m.params.input.filter(i=>i.type==='skill'))}}});
    send({method:'turn/completed',params:{threadId:'fresh',turn:{id:'turn',status:'completed'}}});
  }
});
`

function executionInput(): ReturnType<typeof executionInputSchema.parse> {
  return executionInputSchema.parse({
    id: randomUUID(),
    ideaId: randomUUID(),
    specificationRevisionId: randomUUID(),
    breakdownRevisionId: randomUUID(),
    ticket: {
      id: randomUUID(),
      title: 'Accepted task',
      objective: 'Accepted scope',
      exclusions: 'No publication',
      acceptanceCriteria: ['Verify scope'],
      requirementIds: [randomUUID()],
      decisionIds: [],
      blockers: []
    },
    problem: 'Original problem',
    intendedBehavior: 'Accepted behavior',
    constraints: 'Human approval',
    nonGoals: 'No extra work',
    requirements: [],
    decisions: [],
    methods: {
      planning: emptySkillMethod('planning'),
      implementation: emptySkillMethod('implementation')
    },
    blockerWorkItemIds: [],
    createdAt: new Date().toISOString()
  })
}

test('accepted input survives provider session loss outside history truncation and retains an immutable Turn snapshot', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-input-handoff-'))
  const input = executionInput()
  const child = new OwnedProcess(
    process.execPath,
    ['-e', runtimeScript],
    process.env,
    directory,
    true,
    () => {}
  )
  const conversation = new RuntimeConversation(null, () => {})
  try {
    const connect = async (): Promise<{ process: OwnedProcess }> => ({ process: child })
    await conversation.send('Start planning', directory, connect, [], undefined, {
      executionInput: input
    })
    await conversation.whenFinished()
    expect(conversation.finalAssistantText).toContain(`Immutable accepted Idea input ${input.id}`)
    input.problem = 'Mutated caller value'
    expect(conversation.projection().turns[0].executionInput?.problem).toBe('Original problem')
    await conversation.send('Continue planning', directory, connect, [], undefined, {
      executionInput: conversation.projection().turns[0].executionInput
    })
    await conversation.whenFinished()
    expect(conversation.finalAssistantText).toContain('The provider session was lost')
    expect(conversation.finalAssistantText).toContain(
      `Current request:\nContinue planning\n\nImmutable accepted Idea input ${input.id}`
    )
    const turn = conversation.projection().turns.at(-1)!
    const { prompt: _prompt, assistantText: _assistantText, ...record } = turn
    void _prompt
    void _assistantText
    expect(conversationTurnRecordSchema.parse(record).executionInput?.problem).toBe(
      'Original problem'
    )
  } finally {
    conversation.dispose()
    await child.stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test('implementation starts and fresh-session ordinary sends use the Run snapshot and recheck readiness', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-run-handoff-'))
  const execute = promisify(execFile)
  const repository = join(directory, 'repository')
  const persistence = new PersistenceService(join(directory, 'state'))
  const projects = new ProjectService(persistence)
  const target = { providerId: 'codex' as const, modelId: 'test-model', effort: null }
  const children: OwnedProcess[] = []
  let service: ConversationService | undefined
  let blocked = false
  try {
    await mkdir(repository)
    await execute('git', ['init', repository])
    await execute('git', ['-C', repository, 'config', 'user.name', 'Test'])
    await execute('git', ['-C', repository, 'config', 'user.email', 'test@example.com'])
    await mkdir(join(repository, 'plan-method'))
    await writeFile(join(repository, 'plan-method', 'SKILL.md'), '# Plan accepted scope')
    await writeFile(
      join(repository, 'plan-method', 'cubit-skill.json'),
      JSON.stringify({ slots: ['planning', 'implementation'] })
    )
    await execute('git', ['-C', repository, 'add', '.'])
    await execute('git', ['-C', repository, 'commit', '-m', 'Base'])
    const project = await projects.request({
      action: 'create',
      name: 'Repo',
      description: '',
      color: 'theme',
      repositoryLocation: repository
    })
    if (!project.ok || !project.project) throw new Error('Project missing')
    const item = await projects.request({
      action: 'createWorkItem',
      projectId: project.project.id,
      name: 'Accepted task',
      description: '',
      assistanceMode: true
    })
    if (!item.ok) throw new Error('Item missing')
    const workItemId = item.workItems[0].id
    const input = executionInput()
    const path = join(repository, 'plan-method', 'SKILL.md')
    const catalog = [
      {
        id: skillIdentity('repo', path),
        name: 'plan-method',
        description: 'Planning',
        scope: 'repo',
        path
      }
    ]
    input.methods.planning = await new SkillMethods().pin(catalog, catalog, 'planning', 1)
    input.methods.implementation = await new SkillMethods().pin(
      catalog,
      catalog,
      'implementation',
      1
    )
    const planningItem = await projects.request({
      action: 'createWorkItem',
      projectId: project.project.id,
      name: 'Plan with captured scope',
      description: 'Short label',
      assistanceMode: true
    })
    if (!planningItem.ok) throw new Error('Planning item missing')
    let estimateDescription = ''
    const plan = implementationPlanSections
      .map((heading) => `## ${heading}\n\nImplement accepted scope.`)
      .join('\n\n')
    const now = new Date().toISOString()
    const proposalId = randomUUID()
    const record = conversationRecordSchema.parse({
      id: randomUUID(),
      projectId: project.project.id,
      title: 'Planning',
      titleIsCustom: true,
      purpose: 'planning',
      workItemId,
      turns: [
        {
          id: proposalId,
          messages: [],
          implementationPlan: plan,
          executionInput: input,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now
        }
      ],
      selectedTurnId: proposalId,
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null },
      target
    })
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: [record],
        workItems: state.workItems.map((workItem) => ({ ...workItem, executionInput: input }))
      }
    }))
    service = createConversationService({
      executionDirectory: (id) => projects.executionDirectory(id),
      connect: async () => {
        const child = new OwnedProcess(
          process.execPath,
          ['-e', runtimeScript],
          process.env,
          directory,
          true,
          () => {}
        )
        children.push(child)
        return { process: child }
      },
      persistence,
      targets: () => [{ ...target, name: 'Test', efforts: null, defaultEffort: null }],
      defaultTarget: () => target,
      workItemDirectory: async (id) => {
        if (blocked) throw new UserFacingError('Prerequisite base is stale.')
        return projects.workItemExecutionDirectory(id)
      },
      prepareWorkItemDirectory: (id) => projects.prepareWorkItemExecutionDirectory(id),
      estimateDifficulty: async (value) => {
        estimateDescription = value.workItemDescription
        return {
          difficulty: 'easy',
          modelCategory: 'balanced',
          reasoningEffort: 'low',
          rationale: 'Accepted scoped work',
          uncertainty: 'low',
          missingContext: '',
          executionLimits: { wallClockMinutes: 90 }
        }
      }
    })
    expect((await service.load()).ok).toBe(true)
    const planning = await service.request({
      action: 'startPlanning',
      workItemId: planningItem.workItems.at(-1)!.id,
      estimateTarget: target,
      planningTarget: target
    })
    if (!planning.ok || !planning.conversation) throw new Error(JSON.stringify(planning))
    let planningTurn: ReturnType<RuntimeConversation['projection']>['turns'][number] | undefined
    for (let attempt = 0; attempt < 200; attempt++) {
      const reply = await service.request({
        action: 'read',
        conversationId: planning.conversation.id
      })
      if (
        reply.ok &&
        reply.conversation?.status === 'completed' &&
        reply.conversation.turns.length === 1
      ) {
        planningTurn = reply.conversation.turns.at(-1)
        break
      }
      await delay(10)
    }
    expect(estimateDescription).toContain(`Immutable accepted Idea input ${input.id}`)
    expect(planningTurn?.executionInput).toEqual(input)
    expect(planningTurn?.method?.dispatched).toEqual(input.methods.planning.inputs)
    expect(planningTurn?.assistantText).toContain('plan-method')
    await service.flush()
    expect(
      await service.request({
        action: 'send',
        conversationId: planning.conversation.id,
        prompt: 'Refine accepted scope'
      })
    ).toMatchObject({ ok: true })
    for (let attempt = 0; attempt < 200; attempt++) {
      const reply = await service.request({
        action: 'read',
        conversationId: planning.conversation.id
      })
      if (reply.ok && reply.conversation?.status === 'completed') {
        planningTurn = reply.conversation.turns.at(-1)
        break
      }
      await delay(10)
    }
    expect(planningTurn?.method?.dispatched).toEqual(input.methods.planning.inputs)
    expect(planningTurn?.executionInput).toEqual(input)
    const accepted = await service.request({
      action: 'acceptPlanning',
      conversationId: record.id,
      proposalId,
      target
    })
    if (!accepted.ok || !accepted.conversation) throw new Error(JSON.stringify(accepted))
    const implementationId = accepted.conversation.id
    const finished = async (): Promise<void> => {
      for (let attempt = 0; attempt < 200; attempt++) {
        const reply = await service!.request({ action: 'read', conversationId: implementationId })
        if (reply.ok && reply.conversation?.status === 'completed') return
        await delay(10)
      }
      throw new Error('Implementation did not finish')
    }
    await finished()
    await service.flush()
    const saved = await persistence.load()
    if (!saved.ok) throw new Error('State missing')
    expect(saved.value.workItems[0].implementationRuns[0].executionInput).toEqual(input)
    const workspace = await projects.workItemExecutionDirectory(workItemId)
    expect(saved.value.workItems[0].implementationRuns[0].method?.selected[0].path).toBe(
      join(workspace, 'plan-method', 'SKILL.md')
    )
    expect(saved.value.workItems[0].implementationRuns[0].method?.selected[0].digest).not.toBe(
      input.methods.implementation.selected[0].digest
    )
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((workItem) => ({
          ...workItem,
          executionInput: { ...input, id: randomUUID(), problem: 'Later unrelated scope' }
        }))
      }
    }))
    blocked = true
    expect(
      await service.request({
        action: 'send',
        conversationId: implementationId,
        prompt: 'Continue'
      })
    ).toMatchObject({ ok: false, error: expect.stringContaining('stale') })
    blocked = false
    expect(
      await service.request({
        action: 'send',
        conversationId: implementationId,
        prompt: 'Continue'
      })
    ).toMatchObject({ ok: true })
    await finished()
    const reply = await service.request({ action: 'read', conversationId: implementationId })
    if (!reply.ok) throw new Error(reply.error)
    const turn = reply.conversation!.turns.at(-1)!
    expect(turn.executionInput).toEqual(input)
    expect(turn.assistantText).toContain(
      `Current request:\nContinue\n\nImmutable accepted Idea input ${input.id}`
    )
    expect(turn.assistantText).not.toContain('Later unrelated scope')
    expect(turn.assistantText).toContain(
      join(workspace, 'plan-method', 'SKILL.md').replaceAll('\\', '\\\\')
    )
    await service.flush()
    await writeFile(
      join(workspace, 'plan-method', 'SKILL.md'),
      '# Newly reviewed implementation method'
    )
    expect(
      await service.request({
        action: 'send',
        conversationId: implementationId,
        prompt: 'Continue'
      })
    ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: state.projects.map((project) => ({
          ...project,
          skillPreset: {
            name: 'Matt',
            version: 1,
            revision: 1,
            selections: { implementation: catalog[0] }
          }
        }))
      }
    }))
    const restarted = await service.request({
      action: 'restartMethod',
      conversationId: implementationId
    })
    if (!restarted.ok) throw new Error(JSON.stringify(restarted))
    await finished()
    await service.flush()
    const changed = await persistence.load()
    if (!changed.ok) throw new Error('State missing')
    const runs = changed.value.workItems[0].implementationRuns
    expect(runs).toHaveLength(2)
    expect(runs[0].executionInput).toEqual(input)
    expect(runs[1].executionInput?.id).not.toBe(input.id)
    expect(runs[1].executionInput?.problem).toBe('Original problem')
    expect(runs[1].executionInput?.methods.implementation.selected[0].files[0].content).toBe(
      '# Newly reviewed implementation method'
    )
    await writeFile(join(repository, 'plan-method', 'SKILL.md'), '# Newly reviewed planning method')
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        projects: state.projects.map((project) => ({
          ...project,
          skillPreset: {
            name: 'Matt',
            version: 1,
            revision: 2,
            selections: { implementation: catalog[0], planning: catalog[0] }
          }
        }))
      }
    }))
    expect(
      await service.request({
        action: 'send',
        conversationId: planning.conversation.id,
        prompt: 'Refine scope'
      })
    ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
    const planningRestart = await service.request({
      action: 'restartMethod',
      conversationId: planning.conversation.id
    })
    if (!planningRestart.ok) throw new Error(JSON.stringify(planningRestart))
    for (let attempt = 0; attempt < 200; attempt++) {
      const reply = await service.request({
        action: 'read',
        conversationId: planning.conversation.id
      })
      if (
        reply.ok &&
        reply.conversation?.status === 'completed' &&
        reply.conversation.turns.length > 2
      ) {
        const turns = reply.conversation.turns
        expect(turns[0].executionInput).toEqual(input)
        const nextInput = turns.at(-1)!.executionInput!
        expect(nextInput.id).not.toBe(input.id)
        expect(nextInput.problem).toBe('Later unrelated scope')
        expect(nextInput.methods.planning.selected[0].files[0].content).toBe(
          '# Newly reviewed planning method'
        )
        break
      }
      if (attempt === 199) throw new Error('Restarted planning did not finish')
      await delay(10)
    }
    await service.flush()
    const final = await persistence.load()
    if (!final.ok) throw new Error('State missing')
    expect(final.value.workItems[0].implementationRuns).toEqual(runs)
  } finally {
    await service?.flush()
    await Promise.all(children.map((child) => child.stop()))
    await rm(directory, { recursive: true, force: true })
  }
})
