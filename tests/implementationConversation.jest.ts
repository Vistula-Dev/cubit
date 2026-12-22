import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import type { ConversationService } from '../src/main/conversations/ConversationService.ts'
import { createConversationService } from './support/conversationService.ts'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import {
  conversationRecordSchema,
  type Conversation,
  type ConversationEvent
} from '../src/shared/conversations.ts'
import { implementationPlanSections } from '../src/shared/implementationPlan.ts'
import { getWorkItemLifecycle } from '../src/shared/workItemLifecycle.ts'
import { getSavedPlans } from '../src/shared/planning.ts'

const execute = promisify(execFile)
const target = { providerId: 'codex' as const, modelId: 'test-model', effort: null }
const plan = implementationPlanSections
  .map((heading) => `## ${heading}\n\nImplement yellow interface.`)
  .join('\n\n')
const fakeRuntime = String.raw`
const rl = require('node:readline').createInterface({ input: process.stdin });
const fs = require('node:fs');
const path = require('node:path');
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
let sequence = 0;
let cwd;
let developer;
rl.on('line', request => {
  const m = JSON.parse(request);
  if (m.method === 'plugin/read') return send({id:m.id,error:{code:-32601,message:'Not installed'}});
  if (m.method === 'experimentalFeature/list') return send({id:m.id,result:{data:[],nextCursor:null}});
  if (m.method === 'skills/list') return send({ id: m.id, result: { data: [{ cwd: m.params.cwds[0], errors: [], skills: ['method', 'alternative'].map(name => ({ name, description: name, path: path.join(m.params.cwds[0], name, 'SKILL.md'), scope: 'repo', enabled: true })) }] } });
  if (m.method === 'thread/resume') return send({ id: m.id, error: { code: -1, message: 'Session lost' } });
  if (m.method === 'thread/start') {
    cwd = m.params.cwd;
    developer = m.params.developerInstructions;
    send({ id: m.id, result: { thread: { id: 'thread-' + (++sequence) } } });
  }
  if (m.method === 'turn/start') {
    const turnId = 'turn-' + (++sequence);
    const threadId = m.params.threadId;
    const input = m.params.input.find(item => item.type === 'text').text;
    const text = input.includes('Current request:\n') ? input.split('Current request:\n').at(-1) : input;
    send({ id: m.id, result: { turn: { id: turnId, status: 'inProgress' } } });
    let response = 'Implemented changes.';
    if (text.startsWith('Generate a Git commit message')) {
      if (!text.includes('Project format: feat:') || m.params.sandboxPolicy.type !== 'readOnly') throw Error('Missing commit format or unsafe generator');
      send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'progress', phase: 'commentary', text: "I'll check the repository's commit-message guidance." } } });
      response = 'feat: Make the interface yellow';
    } else if (text.startsWith('Generate an implementation change prompt')) {
      if (m.params.sandboxPolicy.type !== 'readOnly') throw Error('Prompt generation must be read-only');
      const contextPath = JSON.parse(text.match(/full review context at (".*?")/)[1]);
      const context = JSON.parse(fs.readFileSync(contextPath, 'utf8'));
      if (!context.review.some(turn => turn.messages.some(message => message.content.includes('Fulfillment')))) throw Error('Missing review findings');
      response = 'Resolve the outstanding review findings and verify the configured checks.';
    } else if (developer.includes('Review the correctness')) {
      if (m.params.sandboxPolicy.type !== 'workspaceWrite') throw Error('Review must permit workspace writes');
      if (text.startsWith('Perform the compliance')) {
        const contextPath = JSON.parse(text.match(/complete review context at (".*?")/)[1]);
        const context = JSON.parse(fs.readFileSync(contextPath, 'utf8'));
        if (!context.conversations.some(c => c.purpose === 'planning') || !context.conversations.some(c => c.purpose === 'implementation')) throw Error('Missing full conversation context');
        if (!context.results.some(c => c.outcome === 'fail') || !context.standards.some(s => s.path === 'AGENTS.md')) throw Error('Missing check/standards evidence');
      }
      if (text.startsWith('Fix review finding')) fs.writeFileSync(path.join(cwd, 'review-fix.txt'), 'fixed during review');
      response = '## Automated checks\n\nFailing check reported.\n\n## Compliance\n\nStandards checked.\n\n## Fulfillment\n\nRequirements checked.\n\n<!-- cubit-review-changes: required -->';
      if (text.startsWith('Fix review finding')) response = response.replace('<!-- cubit-review-changes: required -->', '') + '\n\n## Must fix\n\n1. Correct the remaining date-boundary issue.';
      if (text.startsWith('All findings resolved')) response = response.replace('cubit-review-changes: required', 'cubit-review-changes: none');
    } else {
      if (!m.params.input.some(item => item.type === 'skill' && item.path === path.join(cwd, 'method', 'SKILL.md'))) throw Error('Missing pinned native method');
      if (!developer.includes('Never create commits') || !developer.includes('external side effects')) throw Error('Missing implementation boundaries');
      if (m.params.sandboxPolicy.type !== 'workspaceWrite') throw Error('Missing workspace writes');
      fs.writeFileSync(path.join(cwd, 'implementation.txt'), text.startsWith('Edited post-review prompt') ? 'post-review yellow' : text.includes('follow-up') ? 'revised yellow' : text.startsWith('Retry') ? 'recovered yellow' : 'yellow');
    }
    send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'answer', delta: response } });
    send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'answer', phase: 'final_answer', text: response } } });
    send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: text === 'fail turn' ? 'failed' : 'completed' } } });
  }
});
`

async function waitFor(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 7000
  while (!check() && Date.now() < deadline) await delay(20)
  expect(check()).toBe(true)
}

test('accepting plans starts a separate iterative implementation, commits only on acceptance, and retries invisibly', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-implementation-conversation-'))
  const repository = join(directory, 'repository')
  const persistence = new PersistenceService(join(directory, 'state'))
  const projects = new ProjectService(persistence)
  const git = (args: string[], cwd = repository): Promise<{ stdout: string }> =>
    execute('git', args, { cwd, windowsHide: true })
  const children: OwnedProcess[] = []
  const events: ConversationEvent[] = []
  let slot: string | null = null
  let executionBlocked = false
  let service: ConversationService | undefined
  try {
    for (const name of ['method', 'alternative']) {
      await mkdir(join(repository, name), { recursive: true })
      await writeFile(join(repository, name, 'SKILL.md'), '# Implement accepted scope')
      await writeFile(
        join(repository, name, 'cubit-skill.json'),
        JSON.stringify({ slots: ['implementation'] })
      )
    }
    await execute('git', ['init', repository])
    await git(['config', 'user.name', 'Test'])
    await git(['config', 'user.email', 'test@example.com'])
    await writeFile(join(repository, 'base.txt'), 'base')
    await writeFile(join(repository, 'AGENTS.md'), 'Use project standards.')
    await git(['add', '.'])
    await git(['commit', '-m', 'Base'])
    const createdProject = await projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'theme',
      repositoryLocation: repository
    })
    expect(createdProject.ok).toBe(true)
    if (!createdProject.ok) return
    const projectId = createdProject.project!.id
    await projects.request({
      action: 'edit',
      projectId,
      name: 'Project',
      description: '',
      color: 'theme',
      checks: [
        { id: crypto.randomUUID(), name: 'Pass', script: 'node -e "console.log(123)"' },
        {
          id: crypto.randomUUID(),
          name: 'Fail',
          script: 'node -e "console.error(456); process.exit(1)"'
        }
      ],
      commitInstructions: 'Project format: feat:'
    })
    const createdItem = await projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Yellow interface',
      description: '',
      assistanceMode: true
    })
    expect(createdItem.ok).toBe(true)
    if (!createdItem.ok) return
    const workItemId = createdItem.workItems[0].id
    const now = new Date().toISOString()
    const proposalId = crypto.randomUUID()
    const record = conversationRecordSchema.parse({
      id: crypto.randomUUID(),
      projectId,
      title: 'Yellow interface',
      titleIsCustom: true,
      purpose: 'planning',
      workItemId,
      turns: [
        {
          id: proposalId,
          messages: [],
          implementationPlan: plan,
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
    expect(
      (
        await persistence.update((state) => ({
          ok: true,
          value: { ...state, conversations: [record] }
        }))
      ).ok
    ).toBe(true)
    const connector = async (): Promise<{ process: OwnedProcess }> => {
      const child = new OwnedProcess(
        process.execPath,
        ['-e', fakeRuntime],
        process.env,
        repository,
        true,
        () => {}
      )
      children.push(child)
      return { process: child }
    }
    service = createConversationService({
      executionDirectory: async () => repository,
      connect: connector,
      emit: (event) => events.push(event),
      persistence,
      targets: () => [
        { ...target, name: 'Test', efforts: null, defaultEffort: null },
        { ...target, modelId: 'another-model', name: 'Another', efforts: null, defaultEffort: null }
      ],
      defaultTarget: () => target,
      claimRun: (id) => {
        if (slot) throw Error('An Agent Run is already active.')
        slot = id
      },
      releaseRun: (id) => {
        if (slot === id) slot = null
      },
      workItemDirectory: (id) => projects.workItemExecutionDirectory(id),
      prepareWorkItemDirectory: (id) => projects.prepareWorkItemExecutionDirectory(id),
      beforeWorkItemExecution: async () => {
        if (executionBlocked) throw new Error('Task source blocks execution.')
      }
    })
    expect((await service.load()).ok).toBe(true)
    const methods = await service.request({ action: 'readPreset', projectId })
    if (!methods.ok) throw new Error(methods.error)
    const selectedMethod = methods.compatibility!.find(
      ({ skill }) => skill.name === 'method'
    )!.skill
    const alternative = methods.compatibility!.find(
      ({ skill }) => skill.name === 'alternative'
    )!.skill
    expect(
      (
        await service.request({
          action: 'selectPresetSkill',
          projectId,
          slot: 'implementation',
          skillId: selectedMethod.id,
          revision: 0
        })
      ).ok
    ).toBe(true)
    expect(
      await service.request({ action: 'acceptPlanning', conversationId: record.id, proposalId })
    ).toMatchObject({ ok: true, implementationTargetRequired: true })
    expect((await projects.request({ action: 'state' })).workItems[0].workspace).toBeNull()
    slot = 'another-run'
    expect(
      (
        await service.request({
          action: 'acceptPlanning',
          conversationId: record.id,
          proposalId,
          target
        })
      ).ok
    ).toBe(false)
    expect(getSavedPlans((await projects.request({ action: 'state' })).workItems[0])).toHaveLength(
      0
    )
    slot = null
    const prepared = await projects.prepareWorkItemExecutionDirectory(workItemId)
    await writeFile(
      join(prepared, 'method/cubit-skill.json'),
      JSON.stringify({ slots: ['review'] })
    )
    expect(
      (
        await service.request({
          action: 'acceptPlanning',
          conversationId: record.id,
          proposalId,
          target
        })
      ).ok
    ).toBe(false)
    expect(getSavedPlans((await projects.request({ action: 'state' })).workItems[0])).toHaveLength(
      0
    )
    await writeFile(
      join(prepared, 'method/cubit-skill.json'),
      JSON.stringify({ slots: ['implementation'] })
    )
    const started = await service.request({
      action: 'acceptPlanning',
      conversationId: record.id,
      proposalId,
      target
    })
    expect(started).toMatchObject({ ok: true })
    if (!started.ok || !started.conversation) return
    const implementationId = started.conversation.id
    expect(implementationId).not.toBe(record.id)
    const latest = (): Conversation | undefined =>
      events.findLast(({ conversation }) => conversation.id === implementationId)?.conversation
    await waitFor(() => latest()?.status === 'completed' && Boolean(latest()?.turns.at(-1)?.diff))
    expect(slot).toBeNull()
    expect(latest()?.turns.at(-1)?.promptOrigin).toBe('injected')
    expect(latest()?.turns.at(-1)?.method).toMatchObject({
      slot: 'implementation',
      presetRevision: 1,
      dispatched: [expect.any(String)]
    })
    expect(
      (
        await service.request({
          action: 'selectPresetSkill',
          projectId,
          slot: 'implementation',
          skillId: alternative.id,
          revision: 1
        })
      ).ok
    ).toBe(true)
    const pinnedRun = latest()!.implementationRun!
    const methodPath = latest()!.turns.at(-1)!.method!.selected[0].path
    const workspaceCatalog = await service.request({
      action: 'listSkills',
      conversationId: implementationId
    })
    expect(workspaceCatalog.ok && workspaceCatalog.skills![0].path).toBe(methodPath)
    expect(methodPath).not.toBe(selectedMethod.path)
    expect(methodPath).toBe(
      join(await projects.workItemExecutionDirectory(workItemId), 'method/SKILL.md')
    )
    await writeFile(methodPath, '# Changed')
    expect(
      await service.request({
        action: 'send',
        conversationId: implementationId,
        prompt: 'Continue'
      })
    ).toEqual({ ok: false, error: expect.stringContaining('changed') })
    expect(latest()!.implementationRun!.id).toBe(pinnedRun.id)
    await writeFile(methodPath, '# Implement accepted scope')
    // Keep subsequent new attempts on the original method; the active Run kept revision 1.
    expect(
      (
        await service.request({
          action: 'selectPresetSkill',
          projectId,
          slot: 'implementation',
          skillId: selectedMethod.id,
          revision: 2
        })
      ).ok
    ).toBe(true)
    const workspace = await projects.workItemExecutionDirectory(workItemId)
    expect((await git(['branch', '--show-current'], workspace)).stdout.trim()).toBe(
      'cubit/yellow-interface'
    )
    expect((await git(['rev-list', '--count', 'HEAD'], workspace)).stdout.trim()).toBe('1')
    expect((await git(['status', '--short'])).stdout).toBe('')
    const oversized = join(workspace, 'oversized.txt')
    await writeFile(oversized, 'large line of text\n'.repeat(600_000))
    expect(
      await service.request({ action: 'implementationChanges', conversationId: implementationId })
    ).toEqual({
      ok: false,
      error: expect.stringContaining('Git returned too much data')
    })
    await rm(oversized)
    expect(
      (
        await service.request({
          action: 'send',
          conversationId: implementationId,
          prompt: 'feedback',
          permission: 'restricted'
        })
      ).ok
    ).toBe(false)
    await writeFile(join(workspace, 'user-edit.txt'), 'Human change')
    expect(
      (await service.request({ action: 'finishImplementation', conversationId: implementationId }))
        .ok
    ).toBe(false)
    const accepted = await service.request({
      action: 'finishImplementation',
      conversationId: implementationId,
      target
    })
    expect(accepted).toMatchObject({
      ok: true,
      conversation: { purpose: 'review', reviewRun: { profile: { target } } }
    })
    if (!accepted.ok || !accepted.conversation) throw Error('Review did not start')
    const reviewId = accepted.conversation.id
    const latestReview = (): Conversation | undefined =>
      events.findLast(({ conversation }) => conversation.id === reviewId)?.conversation
    await waitFor(() => latestReview()?.status === 'completed' && slot === null)
    const reviewState = await persistence.load()
    if (!reviewState.ok) throw Error('State unavailable')
    const reviewEvents = reviewState.value.workItems[0].timeline
      .filter(({ type }) =>
        ['review_requested', 'checks_started', 'checks_complete', 'review_started'].includes(type)
      )
      .map(({ type }) => type)
    expect(reviewEvents).toEqual([
      'review_requested',
      'checks_started',
      'checks_complete',
      'review_started'
    ])
    expect(latestReview()?.turns[0].assistantText).toContain('## Fulfillment')
    expect((await git(['log', '-1', '--format=%s'], workspace)).stdout.trim()).toBe(
      'feat: Make the interface yellow'
    )
    expect((await git(['show', 'HEAD:user-edit.txt'], workspace)).stdout.trim()).toBe(
      'Human change'
    )
    expect(
      (await service.request({ action: 'finishImplementation', conversationId: implementationId }))
        .ok
    ).toBe(false)
    expect((await git(['rev-list', '--count', 'HEAD'], workspace)).stdout.trim()).toBe('2')
    // A new planning proposal reopens the same implementation conversation and thread history.
    const revisedId = crypto.randomUUID()
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: state.conversations.map((candidate) =>
          candidate.id === record.id
            ? {
                ...candidate,
                turns: [
                  ...candidate.turns,
                  {
                    ...record.turns[0],
                    id: revisedId,
                    implementationPlan: plan + '\n\nRevised plan.'
                  }
                ]
              }
            : candidate
        )
      }
    }))
    await service.load()
    const revised = await service.request({
      action: 'acceptPlanning',
      conversationId: record.id,
      proposalId: revisedId
    })
    expect(revised.ok && revised.conversation?.id).toBe(implementationId)
    expect(revised.ok && revised.implementationTargetRequired).not.toBe(true)
    expect(revised.ok && revised.conversation?.implementationRun?.profile.target).toEqual(target)
    await waitFor(() => latest()?.turns.length === 2 && latest()?.status === 'completed')
    expect(await readFile(join(workspace, 'implementation.txt'), 'utf8')).toBe('revised yellow')
    expect(
      (
        await service.request({
          action: 'send',
          conversationId: implementationId,
          prompt: 'fail turn',
          permission: 'allowSafe'
        })
      ).ok
    ).toBe(true)
    await waitFor(() => latest()?.status === 'failed')
    const failedCount = latest()!.turns.length
    // Simulate an application closing mid-turn; restore retains partial output and cursor.
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: state.conversations.map((candidate) =>
          candidate.id === implementationId
            ? {
                ...candidate,
                status: 'active',
                turns: candidate.turns.map((turn, index) =>
                  index === candidate.turns.length - 1
                    ? { ...turn, status: 'active', error: null }
                    : turn
                )
              }
            : candidate
        ),
        workItems: state.workItems.map((item) => ({
          ...item,
          implementationRuns: item.implementationRuns.map((run) => ({
            ...run,
            status: 'active',
            finishedAt: null
          }))
        }))
      }
    }))
    expect((await service.load()).ok).toBe(true)
    const recovered = await service.request({ action: 'read', conversationId: implementationId })
    expect(recovered).toMatchObject({
      ok: true,
      conversation: { status: 'interrupted', turns: expect.any(Array) }
    })
    expect(recovered.ok && recovered.conversation?.turns.at(-1)?.assistantText).toBe(
      'Implemented changes.'
    )
    expect(
      (await service.request({ action: 'resumeImplementation', conversationId: implementationId }))
        .ok
    ).toBe(true)
    await waitFor(
      () => latest()?.status === 'completed' && latest()?.turns.length === failedCount + 1
    )
    expect(latest()?.turns.at(-1)?.promptOrigin).toBe('injected')
    expect(
      (await service.request({ action: 'resumeImplementation', conversationId: implementationId }))
        .ok
    ).toBe(false)
    const secondAcceptance = await service.request({
      action: 'finishImplementation',
      conversationId: implementationId,
      target: { ...target, modelId: 'another-model' }
    })
    if (!secondAcceptance.ok) throw new Error(secondAcceptance.error)
    expect(secondAcceptance).toMatchObject({ ok: true, conversation: { id: reviewId, target } })
    await waitFor(
      () =>
        latestReview()?.turns.length === 2 &&
        latestReview()?.status === 'completed' &&
        slot === null
    )
    const state = await persistence.load()
    expect(state.ok).toBe(true)
    if (!state.ok) return
    const item = state.value.workItems[0]
    expect(getSavedPlans(item)).toHaveLength(2)
    expect(item.timeline.filter(({ type }) => type === 'implementation_accepted')).toHaveLength(2)
    expect(item.timeline.filter(({ type }) => type === 'implementation_started')).toHaveLength(1)
    expect(getWorkItemLifecycle(item.timeline, item.implementationRuns)).toBe('review')
    expect(state.value.conversations.find(({ id }) => id === implementationId)?.turns).toHaveLength(
      4
    )
    expect(slot).toBeNull()
    expect(
      (
        await service.request({
          action: 'send',
          conversationId: implementationId,
          prompt: 'follow-up user feedback',
          permission: 'allowSafe'
        })
      ).ok
    ).toBe(true)
    await waitFor(() => latest()?.status === 'completed' && latest()?.turns.length === 5)
    expect(latest()?.turns.at(-1)?.promptOrigin).toBe('user')
    const reopened = await persistence.load()
    expect(
      reopened.ok &&
        getWorkItemLifecycle(
          reopened.value.workItems[0].timeline,
          reopened.value.workItems[0].implementationRuns
        )
    ).toBe('implementing')
    expect(
      (await service.request({ action: 'finishImplementation', conversationId: implementationId }))
        .ok
    ).toBe(true)
    await waitFor(
      () =>
        latestReview()?.turns.length === 3 &&
        latestReview()?.status === 'completed' &&
        slot === null
    )
    expect(
      (
        await service.request({
          action: 'send',
          conversationId: reviewId,
          prompt: 'All findings resolved',
          permission: 'allowAll'
        })
      ).ok
    ).toBe(true)
    await waitFor(
      () =>
        latestReview()?.turns.length === 4 &&
        latestReview()?.status === 'completed' &&
        slot === null
    )
    expect(
      (await service.request({ action: 'generateReviewChanges', conversationId: reviewId })).ok
    ).toBe(false)
    expect(
      (
        await service.request({
          action: 'applyReviewChanges',
          conversationId: reviewId,
          prompt: 'Do not start'
        })
      ).ok
    ).toBe(false)
    expect(
      (
        await service.request({
          action: 'send',
          conversationId: reviewId,
          prompt: 'Fix review finding',
          branch: 'cubit/yellow-interface',
          permission: 'allowAll'
        })
      ).ok
    ).toBe(true)
    await waitFor(
      () =>
        latestReview()?.turns.length === 5 &&
        latestReview()?.status === 'completed' &&
        slot === null
    )
    const draft = await service.request({
      action: 'generateReviewChanges',
      conversationId: reviewId
    })
    if (!draft.ok) throw new Error(draft.error)
    expect(draft).toMatchObject({
      ok: true,
      implementationChangePrompt:
        'Resolve the outstanding review findings and verify the configured checks.'
    })
    expect(latest()?.turns).toHaveLength(5)
    expect(latestReview()?.turns).toHaveLength(5)
    expect(slot).toBeNull()
    expect(
      (
        await service.request({
          action: 'applyReviewChanges',
          conversationId: reviewId,
          prompt: '   '
        })
      ).ok
    ).toBe(false)
    const editedPrompt = 'Edited post-review prompt: fix only the selected finding.'
    const changes = await service.request({
      action: 'applyReviewChanges',
      conversationId: reviewId,
      prompt: editedPrompt
    })
    expect(changes).toMatchObject({ ok: true, conversation: { id: implementationId } })
    await waitFor(
      () => latest()?.turns.length === 6 && latest()?.status === 'completed' && slot === null
    )
    expect(latest()?.turns.at(-1)?.prompt).toBe(editedPrompt)
    expect(await readFile(join(workspace, 'implementation.txt'), 'utf8')).toBe('post-review yellow')
    expect((await service.request({ action: 'retryReview', conversationId: reviewId })).ok).toBe(
      false
    )
    expect(
      (await service.request({ action: 'finishImplementation', conversationId: implementationId }))
        .ok
    ).toBe(true)
    await waitFor(
      () =>
        latestReview()?.turns.length === 6 &&
        latestReview()?.status === 'completed' &&
        slot === null
    )
    await git(['remote', 'add', 'origin', 'git@github.com:owner/repo.git'])
    expect((await service.request({ action: 'completeReview', conversationId: reviewId })).ok).toBe(
      false
    )
    expect((await service.request({ action: 'prepareReview', conversationId: reviewId })).ok).toBe(
      true
    )
    expect((await git(['show', 'HEAD:review-fix.txt'], workspace)).stdout.trim()).toBe(
      'fixed during review'
    )
    expect((await git(['status', '--porcelain'], workspace)).stdout).toBe('')
    await git(['remote', 'remove', 'origin'])
    await git(['remote', 'add', 'origin', 'https://gitlab.com/owner/repo.git'])
    expect((await service.request({ action: 'completeReview', conversationId: reviewId })).ok).toBe(
      true
    )
    expect((await git(['show', 'HEAD:review-fix.txt'])).stdout.trim()).toBe('fixed during review')
    const completed = await persistence.load()
    expect(
      completed.ok &&
        getWorkItemLifecycle(
          completed.value.workItems[0].timeline,
          completed.value.workItems[0].implementationRuns
        )
    ).toBe('completed')
    const newProposalId = crypto.randomUUID()
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: state.conversations.map((candidate) =>
          candidate.id === record.id
            ? {
                ...candidate,
                turns: [
                  ...candidate.turns,
                  {
                    ...record.turns[0],
                    id: newProposalId,
                    implementationPlan: plan + '\n\nUse a new model.'
                  }
                ]
              }
            : candidate
        )
      }
    }))
    await service.load()
    const newTarget = { ...target, modelId: 'another-model' }
    const changedModel = await service.request({
      action: 'acceptPlanning',
      conversationId: record.id,
      proposalId: newProposalId,
      target: newTarget
    })
    expect(changedModel.ok && changedModel.conversation?.id).toBe(implementationId)
    await waitFor(() => latest()?.status === 'completed' && latest()?.turns.length === 7)
    const modelState = await persistence.load()
    expect(
      modelState.ok &&
        modelState.value.workItems[0].implementationRuns.map((run) => run.profile.target.modelId)
    ).toEqual(['test-model'])
    const priorRun = latest()!.implementationRun!
    const priorTurnCount = latest()!.turns.length
    const priorMethod = structuredClone(priorRun.method!)
    const priorCommits = (await git(['rev-list', '--count', 'HEAD'], workspace)).stdout.trim()
    await writeFile(join(workspace, 'retained-human-work.txt'), 'Keep this work')
    await writeFile(methodPath, '# Reviewed method revision 2')
    expect(
      await service.request({
        action: 'send',
        conversationId: implementationId,
        prompt: 'Continue'
      })
    ).toEqual({ ok: false, error: expect.stringContaining('changed') })
    executionBlocked = true
    expect(
      (await service.request({ action: 'restartMethod', conversationId: implementationId })).ok
    ).toBe(false)
    executionBlocked = false
    const restarted = await service.request({
      action: 'restartMethod',
      conversationId: implementationId
    })
    expect(restarted).toMatchObject({ ok: true })
    await waitFor(
      () => latest()?.status === 'completed' && latest()?.turns.length === priorTurnCount + 1
    )
    expect(latest()!.implementationRun!.id).not.toBe(priorRun.id)
    expect(latest()!.implementationRun!.method!.selected[0].digest).not.toBe(
      priorMethod.selected[0].digest
    )
    const retained = await persistence.load()
    if (!retained.ok) throw new Error(retained.error.message)
    expect(retained.value.workItems[0].implementationRuns[0]).toMatchObject({
      id: priorRun.id,
      method: priorMethod,
      status: 'cancelled'
    })
    expect(await readFile(join(workspace, 'retained-human-work.txt'), 'utf8')).toBe(
      'Keep this work'
    )
    expect((await git(['rev-list', '--count', 'HEAD'], workspace)).stdout.trim()).toBe(priorCommits)
    expect((await projects.request({ action: 'resetWorkItem', workItemId })).ok).toBe(true)
    expect(
      await service.request({ action: 'restartMethod', conversationId: implementationId })
    ).toEqual({ ok: false, error: expect.stringContaining('current Stage') })
    const afterReset = await persistence.load()
    expect(afterReset.ok && afterReset.value.workItems[0].implementationRuns).toHaveLength(2)
  } finally {
    await service?.flush()
    await Promise.all(children.map((child) => child.stop()))
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}, 45_000)
