import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { OwnedProcess } from '../src/main/providers/OwnedProcess.ts'
import type { Idea, IdeaReply, IdeaRequest, SpecificationContent } from '../src/shared/ideas.ts'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'
import { RuntimeConversation } from '../src/main/conversations/RuntimeConversation.ts'
import type { ConversationService } from '../src/main/conversations/ConversationService.ts'
import { createConversationService } from './support/conversationService.ts'
import { IdeaService } from '../src/main/ideas/IdeaService.ts'
import type { ConversationSkillsEvent } from '../src/shared/conversations.ts'

let directory: string
let persistence: PersistenceService
let conversations: ConversationService
let ideas: IdeaService
let runtime: OwnedProcess | undefined

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-ideas-'))
  persistence = new PersistenceService(directory)
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => {
      throw new Error('No runtime needed for creation.')
    },
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
})

afterEach(async () => {
  jest.restoreAllMocks()
  await ideas.generation.cancelAll()
  await conversations.flush()
  await runtime?.stop()
  runtime = undefined
  await rm(directory, { recursive: true, force: true })
})

async function command(input: IdeaRequest): Promise<Idea> {
  const reply = await ideas.request(input)
  if (!reply.ok) throw new Error(reply.error)
  return reply.ideas[0]
}

async function waitForTurn(id: string): Promise<string> {
  for (let attempt = 0; attempt < 300; attempt++) {
    const reply = await conversations.request({ action: 'read', conversationId: id })
    if (reply.ok && reply.conversation?.status === 'completed')
      return reply.conversation.turns.at(-1)!.assistantText
    await delay(10)
  }
  throw new Error('Turn did not complete.')
}

const fakeRuntime = String.raw`
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
let thread = 0, turn = 0, context = '';
const waiting = new Map();
const contexts = new Map();
require('node:readline').createInterface({input: process.stdin}).on('line', line => {
  const m = JSON.parse(line), p = m.params;
  if (!m.method && waiting.has(m.id)) {
    const pending = waiting.get(m.id);
    waiting.delete(m.id);
    return send({method:'turn/completed',params:{threadId:pending.threadId,turn:{id:pending.turnId,status:'completed'}}});
  }
  if (m.method === 'thread/resume') {
    if (contexts.get(p.threadId)?.cwd !== p.cwd) throw new Error('Must replace directory-bound thread');
    context = JSON.stringify({cwd:p.cwd, instructions:p.developerInstructions});
    return send({id:m.id,result:{thread:{id:p.threadId}}});
  }
  if (m.method === 'plugin/read') return send({id:m.id,error:{code:-32601,message:'Not installed'}});
  if (m.method === 'experimentalFeature/list') return send({id:m.id,result:{data:[],nextCursor:null}});
  if (m.method === 'skills/list') return send({id:m.id,result:{data:[{cwd:p.cwds[0],skills:require('node:fs').existsSync(require('node:path').join(process.cwd(),'method','SKILL.md')) ? [{name:'spec-method',description:'Draft specification',scope:'repo',path:require('node:path').join(p.cwds[0],'method','SKILL.md'),enabled:true}] : [],errors:[]}]}});
  if (m.method === 'thread/start') {
    if (p.sandbox !== 'read-only' || p.approvalPolicy !== 'never') throw new Error('Unsafe thread');
    context = JSON.stringify({cwd:p.cwd, instructions:p.developerInstructions});
    const id = 'thread-'+(++thread);
    contexts.set(id, {cwd:p.cwd});
    return send({id:m.id,result:{thread:{id}}});
  }
  if (m.method === 'turn/start') {
    if (p.sandboxPolicy.type !== 'readOnly' || p.sandboxPolicy.networkAccess || p.approvalPolicy !== 'never') throw new Error('Unsafe Turn');
    const id='turn-'+(++turn), params={threadId:p.threadId,turnId:id};
    send({id:m.id,result:{turn:{id,status:'inProgress'}}});
    let answer = context;
    const prompt = p.input.find(item => item.type === 'text')?.text ?? '';
    if (prompt.startsWith('Suggest Project creation defaults')) {
      const evidence = JSON.parse(prompt.split('\nContext:\n')[1]);
      if (!prompt.includes('noun phrase') || !prompt.includes('human chose a Project name')) throw Error('Missing naming instructions');
      answer = evidence.title === 'Bad project defaults' ? JSON.stringify({name:'',description:123}) : JSON.stringify({name:'Action Tracker',description:'A TypeScript desktop application for tracking actions.'});
    }
    if (prompt.startsWith('Draft an Idea specification')) {
      const methodPath = require('node:path').join(process.cwd(),'method','SKILL.md');
      if (require('node:fs').existsSync(methodPath) && !p.input.some(item => item.type === 'skill' && item.path === methodPath)) throw Error('Missing selected specification method');
      const evidence = JSON.parse(prompt.split('\nContext:\n')[1]);
      if (evidence.title === 'Cancelled generation') return;
      const latest = evidence.messages.filter(message => message.role === 'user').at(-1);
      const result = {
        problem: evidence.objective, intendedBehavior: latest.text,
        requirements: [{existingId:evidence.currentSpecification?.requirements[0]?.id ?? null,
          text: latest.text, acceptanceCriteria:['Verify '+latest.text], sources:[latest.source]}],
        constraints: evidence.questions.filter(question => !question.answer).map(question => question.text).join('\n'),
        nonGoals: '', sources:[latest.source]
      };
      if (evidence.title === 'Bad source') result.requirements[0].sources[0] = {...latest.source, messageId:require('node:crypto').randomUUID()};
      if (evidence.title === 'Bad requirement') result.requirements[0].existingId = require('node:crypto').randomUUID();
      if (evidence.title === 'Missing evidence') result.requirements[0].sources = [];
      answer = evidence.title === 'Bad JSON' ? 'invalid' : JSON.stringify(result);
    }
    if (prompt.startsWith('Draft an end-to-end Idea task breakdown')) {
      const evidence = JSON.parse(prompt.split('\nContext:\n')[1]);
      const requirementId = evidence.currentSpecification.requirements[0].id;
      const id = evidence.currentBreakdown?.tickets[0]?.id ?? require('node:crypto').randomUUID();
      answer = JSON.stringify({tickets:[{id,title:'Deliver action colors',objective:'Implement accepted action colors',exclusions:'No layout changes',acceptanceCriteria:['Actions use accepted colors'],requirementIds:[requirementId],decisionIds:[],blockers:evidence.title === 'Cyclic breakdown' ? [{ticketId:id,kind:'code'}] : []}],deferrals:[]});
    }
    if (prompt.startsWith('Extract Idea discoveries')) {
      const evidence = JSON.parse(prompt.split('\nContext:\n')[1]);
      const latest = evidence.messages.filter(message => message.role === 'user').at(-1);
      const assistant = evidence.messages.find(message => message.role === 'assistant');
      answer = JSON.stringify({title:'Extracted title',objective:'Extracted objective',
        findings:[{text:latest.text,sources:[latest.source]}],
        questions:[{text:'What should be verified?',blocking:true,sources:[latest.source]}],
        answers:evidence.questions.filter(question => !question.answer).map(question => ({questionId:question.id,answer:'JSON',sources:[evidence.title === 'Agent answer' ? assistant.source : latest.source]}))});
    }
    waiting.set('external-'+turn, params);
    // Establish the streamed Turn so the request exercises a known-Turn denial.
    send({method:'item/agentMessage/delta',params:{...params,itemId:'answer',delta:answer}});
    send({id:'external-'+turn,method:'item/tool/requestUserInput',params:{...params,itemId:'external',questions:[]}});
  }
});`

test('personal Turns stay read-only and Project attachment replaces sessions with retained source context', async () => {
  runtime = new OwnedProcess(
    process.execPath,
    ['-e', fakeRuntime],
    process.env,
    directory,
    true,
    () => {}
  )
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence
  })
  projects.connect({ conversationActive: () => conversations.hasActiveTurn() })
  ideas = new IdeaService(persistence, projects, conversations)
  const idea = await command({ action: 'create', title: 'Discovery', objective: 'Keep evidence' })
  const conversationId = idea.conversationIds[0]
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt: 'Original personal evidence',
      permission: 'allowAll'
    })
  ).toMatchObject({ ok: true })
  const personal = JSON.parse(await waitForTurn(conversationId))
  expect(personal.cwd).toBe(join(directory, 'advisory', idea.id))
  expect(personal.instructions).toContain('external side effects')
  expect(await conversations.request({ action: 'read', conversationId })).toMatchObject({
    ok: true,
    conversation: {
      turns: [{ activities: [expect.objectContaining({ type: 'userInput', status: 'declined' })] }]
    }
  })
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projectReply = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!projectReply.ok) throw new Error(projectReply.error)
  const projectId = projectReply.projects[0].id
  await command({ action: 'attach', ideaId: idea.id, projectId })
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt: 'Use repository evidence',
      permission: 'allowAll'
    })
  ).toMatchObject({ ok: true })
  const attached = JSON.parse(await waitForTurn(conversationId))
  expect(attached.cwd).toBe(directory)
  expect(attached.instructions).toContain('Original personal evidence')
  expect(attached.instructions).toContain(conversationId)
  expect(await projects.request({ action: 'delete', projectId })).toMatchObject({
    ok: false,
    error: expect.stringContaining('Idea')
  })
  expect(await conversations.request({ action: 'delete', conversationId })).toMatchObject({
    ok: false
  })
  expect(
    await conversations.request({ action: 'promote', conversationId, turnId: randomUUID() })
  ).toMatchObject({ ok: false })
  expect(
    await conversations.request({
      action: 'send',
      conversationId,
      prompt: 'Switch branch',
      branch: 'other'
    })
  ).toMatchObject({ ok: false })
  const state = await persistence.load()
  expect(state).toMatchObject({ ok: true, value: { workItems: [] } })
})

test('derived Work Items lock Project association and Project-owned Ideas start with repository context', async () => {
  const execute = promisify(execFile)
  const projects = new ProjectService(persistence)
  await execute('git', ['init', directory], { windowsHide: true })
  const first = await projects.request({
    action: 'create',
    name: 'First',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  const second = await projects.request({
    action: 'create',
    name: 'Second',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!first.ok || !second.ok) throw new Error('Could not create Projects')
  const projectId = first.projects[0].id
  const otherProjectId = second.projects[1].id
  const idea = await command({
    action: 'create',
    title: 'Project discovery',
    objective: 'Preserve derivation',
    projectId
  })
  expect(idea.projectId).toBe(projectId)
  const created = await projects.request({
    action: 'createWorkItem',
    projectId,
    name: 'Derived item',
    description: '',
    assistanceMode: true
  })
  if (!created.ok) throw new Error(created.error)
  expect(
    (
      await persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) => ({
            ...item,
            sourceSpecification: { ideaId: idea.id, revisionId: randomUUID() }
          }))
        }
      }))
    ).ok
  ).toBe(true)
  expect(
    await ideas.request({ action: 'attach', ideaId: idea.id, projectId: otherProjectId })
  ).toMatchObject({ ok: false, error: expect.stringContaining('derived Work Items') })
  const retained = await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(retained.projectId).toBe(projectId)
  expect(await projects.request({ action: 'state' })).toMatchObject({
    ok: true,
    workItems: [expect.objectContaining({ name: 'Derived item' })]
  })
})

test('discarded question suggestions persist without creating tracked questions', async () => {
  let idea = await command({
    action: 'create',
    title: 'Question suggestions',
    objective: 'Clarify the goal'
  })
  idea = await command({ action: 'dismissQuestion', ideaId: idea.id, text: 'Which format?' })
  idea = await command({ action: 'dismissQuestion', ideaId: idea.id, text: 'Which format?' })
  expect(idea.dismissedQuestions).toEqual(['Which format?'])
  expect(idea.questions).toEqual([])
  const restored = await new PersistenceService(directory).load()
  expect(restored.ok && restored.value.ideas[0].dismissedQuestions).toEqual(['Which format?'])
  await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(
    await ideas.request({ action: 'dismissQuestion', ideaId: idea.id, text: 'Other?' })
  ).toMatchObject({ ok: false })
})

test('focused findings retain evidence and conflicting proposals require explicit human adoption', async () => {
  runtime = new OwnedProcess(
    process.execPath,
    ['-e', fakeRuntime],
    process.env,
    directory,
    true,
    () => {}
  )
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence
  })
  ideas = new IdeaService(persistence, projects, conversations)
  let idea = await command({ action: 'create', title: 'Research', objective: 'Reconcile evidence' })
  idea = await command({ action: 'focus', ideaId: idea.id, title: 'Storage research' })
  const conversationId = idea.conversationIds[1]
  await conversations.request({ action: 'send', conversationId, prompt: 'Compare storage' })
  await waitForTurn(conversationId)
  const reply = await conversations.request({ action: 'read', conversationId })
  if (!reply.ok || !reply.conversation) throw new Error('Missing Conversation')
  const turn = reply.conversation.turns[0]
  const source = { conversationId, turnId: turn.id, messageId: turn.messages.at(-1)!.id }
  idea = await command({
    action: 'propose',
    ideaId: idea.id,
    text: 'Use SQLite',
    sources: [source]
  })
  idea = await command({
    action: 'propose',
    ideaId: idea.id,
    text: 'Use JSON files',
    sources: [source]
  })
  expect(idea.findings.map((finding) => finding.status)).toEqual(['proposed', 'proposed'])
  idea = await command({
    action: 'decide',
    ideaId: idea.id,
    findingId: idea.findings[0].id,
    status: 'adopted'
  })
  expect(idea.findings.map((finding) => finding.status)).toEqual(['adopted', 'proposed'])
  expect(idea.findings[0].sources).toEqual([source])
  expect(
    await ideas.request({
      action: 'propose',
      ideaId: idea.id,
      text: 'Invalid evidence',
      sources: [{ ...source, messageId: randomUUID() }]
    })
  ).toMatchObject({ ok: false })
  await command({ action: 'archive', ideaId: idea.id, archived: true })
  expect(
    await conversations.request({ action: 'send', conversationId, prompt: 'Do more' })
  ).toMatchObject({ ok: false })
  const reopened = await command({ action: 'archive', ideaId: idea.id, archived: false })
  expect(reopened.findings).toEqual(idea.findings)
  expect(reopened.conversationIds).toEqual(idea.conversationIds)
})

function specification(): SpecificationContent {
  return {
    problem: 'Discovery needs durability',
    intendedBehavior: 'Restore evidence after restart',
    requirements: [
      {
        id: randomUUID(),
        text: 'Persist Ideas',
        acceptanceCriteria: ['An Idea reopens after restart'],
        sources: []
      }
    ],
    constraints: 'Local storage',
    nonGoals: 'Cloud synchronization',
    decisionIds: [],
    sources: []
  }
}

test('review is atomic for an exact revision and cannot bypass blocking or changed questions', async () => {
  let idea = await command({
    action: 'create',
    title: 'Specification',
    objective: 'Review exact content'
  })
  idea = await command({
    action: 'question',
    ideaId: idea.id,
    text: 'Which storage?',
    blocking: true
  })
  const content = specification()
  idea = await command({ action: 'draft', ideaId: idea.id, baseRevisionId: null, content })
  const first = idea.revisions[0]
  expect(
    await ideas.request({ action: 'review', ideaId: idea.id, revisionId: first.id })
  ).toMatchObject({ ok: false, error: expect.stringContaining('blocking') })
  idea = await command({
    action: 'answer',
    ideaId: idea.id,
    questionId: idea.questions[0].id,
    answer: 'JSON'
  })
  expect(
    await ideas.request({ action: 'review', ideaId: idea.id, revisionId: first.id })
  ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
  idea = await command({ action: 'draft', ideaId: idea.id, baseRevisionId: first.id, content })
  const second = idea.revisions[1]
  expect(
    await ideas.request({ action: 'review', ideaId: idea.id, revisionId: first.id })
  ).toMatchObject({ ok: false })
  idea = await command({ action: 'review', ideaId: idea.id, revisionId: second.id })
  const accepted = structuredClone(idea.revisions[1])
  expect(accepted.reviewedAt).not.toBeNull()
  idea = await command({
    action: 'draft',
    ideaId: idea.id,
    baseRevisionId: second.id,
    content: { ...content, nonGoals: 'Remote publication' }
  })
  expect(idea.revisions[1]).toEqual(accepted)
  expect(idea.revisions[2].reviewedAt).toBeNull()
  expect(idea.revisions[2].content.requirements[0].id).toBe(content.requirements[0].id)
  expect(
    await ideas.request({ action: 'draft', ideaId: idea.id, baseRevisionId: second.id, content })
  ).toMatchObject({ ok: false })
  const current = idea.revisions[2]
  const [review, edit] = await Promise.all([
    ideas.request({ action: 'review', ideaId: idea.id, revisionId: current.id }),
    ideas.request({ action: 'draft', ideaId: idea.id, baseRevisionId: current.id, content })
  ])
  expect(review.ok).toBe(true)
  expect(edit.ok && edit.ideas[0].revisions.at(-1)?.reviewedAt).toBeNull()
})

test('unchanged specifications cannot create duplicate revisions, including after review', async () => {
  let idea = await command({ action: 'create', objective: 'Avoid duplicate revisions' })
  const content = specification()
  idea = await command({ action: 'draft', ideaId: idea.id, baseRevisionId: null, content })
  const first = idea.revisions[0]
  const saveAgain = (): Promise<IdeaReply> =>
    ideas.request({
      action: 'draft',
      ideaId: idea.id,
      baseRevisionId: first.id,
      content
    })
  expect(await saveAgain()).toMatchObject({
    ok: false,
    error: expect.stringContaining('No specification changes')
  })
  idea = await command({ action: 'review', ideaId: idea.id, revisionId: first.id })
  const reviewed = structuredClone(idea.revisions[0])
  expect(await saveAgain()).toMatchObject({ ok: false })
  idea = await command({ action: 'state' })
  expect(idea.revisions).toEqual([reviewed])
  idea = await command({
    action: 'question',
    ideaId: idea.id,
    text: 'Which format?',
    blocking: true
  })
  idea = await command({ action: 'draft', ideaId: idea.id, baseRevisionId: first.id, content })
  expect(idea.revisions).toHaveLength(2)
  expect(idea.revisions[1].questions).toEqual(idea.questions)
  idea = await command({
    action: 'answer',
    ideaId: idea.id,
    questionId: idea.questions[0].id,
    answer: 'JSON'
  })
  idea = await command({
    action: 'draft',
    ideaId: idea.id,
    baseRevisionId: idea.revisions[1].id,
    content
  })
  expect(idea.revisions).toHaveLength(3)
  expect(idea.revisions[2].questions[0].answer).toBe('JSON')
})

test('a personal Idea and its main Conversation restore without a Git Project', async () => {
  const created = await ideas.request({
    action: 'create',
    title: 'Explore offline planning',
    objective: 'Plan without a repository'
  })
  if (!created.ok) throw new Error(created.error)
  expect(created).toMatchObject({ ok: true })
  if (!created.ok) return
  expect(created.ideas).toHaveLength(1)
  const idea = created.ideas[0]
  expect(idea.projectId).toBeNull()
  expect(idea.conversationIds).toHaveLength(1)
  const restored = new IdeaService(
    new PersistenceService(directory),
    new ProjectService(persistence),
    conversations
  )
  expect(await restored.request({ action: 'state' })).toEqual(created)
  expect(await persistence.load()).toMatchObject({ ok: true, value: { projects: [] } })
  expect(await conversations.load()).toEqual({ ok: true, value: undefined })
  expect(
    await conversations.request({ action: 'read', conversationId: idea.conversationIds[0] })
  ).toMatchObject({
    ok: true,
    conversation: { projectId: null, title: 'Explore offline planning' }
  })
  expect(
    (
      await ideas.request({
        action: 'create',
        title: 'Unsafe',
        objective: 'Escape',
        directory: 'C:\\'
      })
    ).ok
  ).toBe(false)
})

async function prepareDraft(
  title = 'Draft from discussion',
  skillEvents?: ConversationSkillsEvent[]
): Promise<Idea> {
  runtime = new OwnedProcess(
    process.execPath,
    ['-e', fakeRuntime],
    process.env,
    directory,
    true,
    () => {}
  )
  const projects = new ProjectService(persistence)
  conversations = createConversationService({
    executionDirectory: (id) => projects.executionDirectory(id),
    connect: async () => ({ process: runtime! }),
    persistence,
    targets: () => [
      {
        providerId: 'codex',
        modelId: 'test-model',
        name: 'Test',
        efforts: null,
        defaultEffort: null
      }
    ],
    defaultTarget: () => ({ providerId: 'codex', modelId: 'test-model', effort: null }),
    emitSkills: (event) => skillEvents?.push(event)
  })
  ideas = new IdeaService(persistence, projects, conversations)
  const idea = await command({ action: 'create', title, objective: 'Identify action colors' })
  await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Use indigo for primary actions'
  })
  await waitForTurn(idea.conversationIds[0])
  return idea
}

test('Project defaults require discussion and only suggest values without creating or attaching a Project', async () => {
  const idea = await prepareDraft()
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  const before = await persistence.load()
  const result = await ideas.request({
    action: 'projectDefaults',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  })
  expect(result).toMatchObject({
    ok: true,
    projectDefaults: {
      name: 'Action Tracker',
      description: 'A TypeScript desktop application for tracking actions.'
    }
  })
  expect(await persistence.load()).toEqual(before)
  const fresh = await ideas.request({ action: 'create', objective: 'No discussion yet' })
  if (!fresh.ok) throw new Error(fresh.error)
  const untouched = fresh.ideas.at(-1)!
  expect(
    await ideas.request({
      action: 'projectDefaults',
      ideaId: untouched.id,
      conversationId: untouched.conversationIds[0]
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('Discuss') })
})

test('Idea generation validates an explicitly selected Model Target', async () => {
  const idea = await prepareDraft()
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  expect(
    await ideas.request({
      action: 'projectDefaults',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0],
      target: { providerId: 'codex', modelId: 'unavailable-model', effort: null }
    })
  ).toMatchObject({ ok: false, error: 'Choose an available Model Target.' })
})

test('invalid Project defaults are rejected and can be retried without side effects', async () => {
  const idea = await prepareDraft('Bad project defaults')
  const request = {
    action: 'projectDefaults',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  } as const
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await ideas.request(request)).toMatchObject({
      ok: false,
      error: expect.stringContaining('invalid content')
    })
  }
  expect(await persistence.load()).toMatchObject({
    ok: true,
    value: { projects: [], ideas: [expect.objectContaining({ projectId: null })] }
  })
})

test('attaching an Idea refreshes its catalog in the new main-owned Project directory', async () => {
  const skillEvents: ConversationSkillsEvent[] = []
  const idea = await prepareDraft('Attachment catalog', skillEvents)
  await mkdir(join(directory, 'method'))
  await writeFile(join(directory, 'method/SKILL.md'), '# Project method')
  const initial = await conversations.request({
    action: 'listSkills',
    conversationId: idea.conversationIds[0]
  })
  expect(initial.ok && initial.skills![0].path).toBe(
    join(directory, 'advisory', idea.id, 'method/SKILL.md')
  )
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projects = new ProjectService(persistence)
  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!project.ok) throw new Error(project.error)
  await command({ action: 'attach', ideaId: idea.id, projectId: project.project!.id })
  for (let attempt = 0; attempt < 100 && !skillEvents.length; attempt++) await delay(10)
  expect(skillEvents.at(-1)?.scopeId).toBe(idea.conversationIds[0])
  expect(skillEvents.at(-1)?.skills[0].path).toBe(join(directory, 'method/SKILL.md'))
  const secondDirectory = join(directory, 'second-project')
  await mkdir(secondDirectory)
  await promisify(execFile)('git', ['init', secondDirectory], { windowsHide: true })
  const secondProject = await projects.request({
    action: 'create',
    name: 'Second',
    description: '',
    color: 'theme',
    repositoryLocation: secondDirectory
  })
  if (!secondProject.ok) throw new Error(secondProject.error)
  skillEvents.length = 0
  await command({ action: 'attach', ideaId: idea.id, projectId: secondProject.project!.id })
  for (let attempt = 0; attempt < 100 && !skillEvents.length; attempt++) await delay(10)
  expect(skillEvents.at(-1)?.skills[0].path).toBe(join(secondDirectory, 'method/SKILL.md'))
})

test('Idea discovery dispatches and pins the Project method across preset changes', async () => {
  let idea = await prepareDraft()
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projects = new ProjectService(persistence)
  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!project.ok) throw new Error(project.error)
  const projectId = project.project!.id
  idea = await command({ action: 'attach', ideaId: idea.id, projectId })
  await mkdir(join(directory, 'method'))
  await writeFile(join(directory, 'method/SKILL.md'), '# Discover')
  await writeFile(
    join(directory, 'method/cubit-skill.json'),
    JSON.stringify({ slots: ['discovery'] })
  )
  const listed = await conversations.request({ action: 'readPreset', projectId })
  if (!listed.ok) throw new Error(listed.error)
  const skill = listed.compatibility![0].skill
  expect(
    (
      await conversations.request({
        action: 'selectPresetSkill',
        projectId,
        slot: 'discovery',
        skillId: skill.id,
        revision: 0
      })
    ).ok
  ).toBe(true)
  idea = await command({ action: 'focus', ideaId: idea.id, title: 'New discovery attempt' })
  const conversationId = idea.conversationIds.at(-1)!
  expect(
    (
      await conversations.request({
        action: 'send',
        conversationId,
        prompt: 'Discover with method'
      })
    ).ok
  ).toBe(true)
  await waitForTurn(conversationId)
  const first = await conversations.request({ action: 'read', conversationId })
  expect(first.ok && first.conversation?.turns.at(-1)?.method).toMatchObject({
    slot: 'discovery',
    presetRevision: 1,
    dispatched: [skill.id]
  })
  expect(
    (
      await conversations.request({
        action: 'selectPreset',
        projectId,
        name: 'Superpowers',
        revision: 1
      })
    ).ok
  ).toBe(true)
  expect(
    (await conversations.request({ action: 'send', conversationId, prompt: 'Continue discovery' }))
      .ok
  ).toBe(true)
  await waitForTurn(conversationId)
  const continued = await conversations.request({ action: 'read', conversationId })
  expect(continued.ok && continued.conversation?.turns.at(-1)?.method).toMatchObject({
    slot: 'discovery',
    presetRevision: 1,
    dispatched: [skill.id]
  })
})

test('automatic specification drafting uses the Project method with retained native dispatch history', async () => {
  let idea = await prepareDraft()
  await promisify(execFile)('git', ['init', directory], { windowsHide: true })
  const projects = new ProjectService(persistence)
  const project = await projects.request({
    action: 'create',
    name: 'Repo',
    description: '',
    color: 'theme',
    repositoryLocation: directory
  })
  if (!project.ok) throw new Error(project.error)
  idea = await command({ action: 'attach', ideaId: idea.id, projectId: project.project!.id })
  await mkdir(join(directory, 'method'))
  await writeFile(join(directory, 'method/SKILL.md'), '# Propose a specification')
  await writeFile(
    join(directory, 'method/cubit-skill.json'),
    JSON.stringify({ slots: ['specification'] })
  )
  const listed = await conversations.request({
    action: 'readPreset',
    projectId: project.project!.id
  })
  if (!listed.ok) throw new Error(listed.error)
  const skill = listed.compatibility![0].skill
  expect(
    (
      await conversations.request({
        action: 'selectPresetSkill',
        projectId: project.project!.id,
        slot: 'specification',
        skillId: skill.id,
        revision: 0
      })
    ).ok
  ).toBe(true)
  const generated = await ideas.request({
    action: 'generate',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    baseRevisionId: null
  })
  expect(generated.ok && generated.generatedContent?.requirements[0].text).toBe(
    'Use indigo for primary actions'
  )
  const state = await persistence.load()
  if (!state.ok) throw new Error(state.error.message)
  expect(state.value.ideas[0].revisions).toEqual([])
  const attempt = state.value.conversations.find(({ sourceIdeaId }) => sourceIdeaId === idea.id)!
  expect(attempt.turns[0].method).toMatchObject({
    slot: 'specification',
    presetRevision: 1,
    dispatched: [skill.id]
  })
  expect(
    await conversations.request({
      action: 'send',
      conversationId: attempt.id,
      prompt: 'Implement now',
      permission: 'allowAll'
    })
  ).toEqual({ ok: false, error: expect.stringContaining('read-only') })
})

test('generating from discussion returns an editable sourced draft without saving or approving anything', async () => {
  let idea = await prepareDraft()
  idea = await command({ action: 'focus', ideaId: idea.id, title: 'Color research' })
  const conversationId = idea.conversationIds[1]
  await conversations.request({
    action: 'send',
    conversationId,
    prompt: 'Use teal instead of indigo'
  })
  const researchContext = JSON.parse(await waitForTurn(conversationId))
  expect(researchContext.instructions).toContain('Use indigo for primary actions')
  const correction = await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Use blue instead of teal'
  })
  expect(correction).toMatchObject({ ok: true })
  const returnedContext = JSON.parse(await waitForTurn(idea.conversationIds[0]))
  expect(returnedContext.instructions).toContain('Use teal instead of indigo')
  const shutdownFlush = jest.spyOn(conversations, 'flush')
  idea = await command({
    action: 'question',
    ideaId: idea.id,
    text: 'Which dark theme?',
    blocking: true
  })
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  const before = await persistence.load()
  const reply = await ideas.request({
    action: 'generate',
    ideaId: idea.id,
    conversationId,
    baseRevisionId: null
  })
  if (!reply.ok || !reply.generatedContent) throw new Error(JSON.stringify(reply))
  expect(reply.generatedContent).toMatchObject({
    problem: 'Identify action colors',
    intendedBehavior: 'Use blue instead of teal',
    constraints: 'Which dark theme?',
    decisionIds: [],
    requirements: [
      {
        text: 'Use blue instead of teal',
        sources: [expect.objectContaining({ conversationId: idea.conversationIds[0] })]
      }
    ]
  })
  expect(reply.ideas[0]).toMatchObject({
    findings: [],
    revisions: [],
    questions: [{ answer: null }]
  })
  const after = await persistence.load()
  if (!before.ok || !after.ok) throw new Error('State unavailable')
  expect(after.value).toEqual({
    ...before.value,
    ideas: before.value.ideas.map((record) =>
      record.id === idea.id
        ? {
            ...record,
            generatedSpecification: {
              content: reply.generatedContent,
              method: expect.objectContaining({ slot: 'specification' })
            }
          }
        : record
    )
  })
  expect(shutdownFlush).not.toHaveBeenCalled()
  shutdownFlush.mockRestore()
  idea = await command({
    action: 'draft',
    ideaId: idea.id,
    baseRevisionId: null,
    content: reply.generatedContent
  })
  expect(idea.revisions[0].reviewedAt).toBeNull()
  const regenerated = await ideas.request({
    action: 'generate',
    ideaId: idea.id,
    conversationId,
    baseRevisionId: idea.revisions[0].id
  })
  expect(regenerated.ok && regenerated.generatedContent?.requirements[0].id).toBe(
    reply.generatedContent.requirements[0].id
  )
  expect(
    await ideas.request({
      action: 'generate',
      ideaId: idea.id,
      conversationId,
      baseRevisionId: null
    })
  ).toMatchObject({ ok: false, error: expect.stringContaining('changed') })
})

test.each(['Bad JSON', 'Bad source', 'Bad requirement', 'Missing evidence'])(
  'invalid generated output is rejected without changing the Idea: %s',
  async (title) => {
    const idea = await prepareDraft(title)
    const reply = await ideas.request({
      action: 'generate',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0],
      baseRevisionId: null
    })
    expect(reply).toMatchObject({ ok: false })
    const retained = await command({ action: 'state' })
    expect(retained.revisions).toEqual([])
  }
)

test('generation does not block Idea commands and rejects a result when its input changes', async () => {
  const idea = await prepareDraft()
  let release!: (content: SpecificationContent) => void
  let started!: () => void
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })
  const generated = new Promise<SpecificationContent>((resolve) => {
    release = resolve
  })
  jest.spyOn(ideas.generation, 'draftSpecification').mockImplementation(() => {
    started()
    return generated.then((content) => ({ content }))
  })
  const pending = ideas.request({
    action: 'generate',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    baseRevisionId: null
  })
  await ready
  await command({
    action: 'edit',
    ideaId: idea.id,
    title: idea.title,
    objective: 'A different outcome'
  })
  release(specification())
  expect(await pending).toMatchObject({
    ok: false,
    error: expect.stringContaining('changed while drafting')
  })
  expect((await command({ action: 'state' })).revisions).toEqual([])
})

test('discussion extraction prepares sourced content and human answers without adopting or rewriting saved data', async () => {
  let idea = await prepareDraft()
  idea = await command({
    action: 'question',
    ideaId: idea.id,
    text: 'Which format?',
    blocking: true
  })
  await conversations.request({
    action: 'send',
    conversationId: idea.conversationIds[0],
    prompt: 'Use JSON'
  })
  await waitForTurn(idea.conversationIds[0])
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  const before = await persistence.load()
  const reply = await ideas.request({
    action: 'extract',
    ideaId: idea.id,
    conversationId: idea.conversationIds[0]
  })
  if (!reply.ok || !reply.discussionSuggestions) throw new Error(JSON.stringify(reply))
  expect(reply.discussionSuggestions).toMatchObject({
    title: 'Extracted title',
    objective: 'Extracted objective',
    findings: [{ text: 'Use JSON' }],
    questions: [{ text: 'What should be verified?' }],
    answers: [{ questionId: idea.questions[0].id, answer: 'JSON' }]
  })
  expect(await persistence.load()).toEqual(before)
  const suggestion = reply.discussionSuggestions.answers[0]
  idea = await command({ action: 'confirmAnswer', ideaId: idea.id, ...suggestion })
  expect(idea.questions[0].answer).toBe('JSON')
  expect(
    await ideas.request({ action: 'confirmAnswer', ideaId: idea.id, ...suggestion, answer: 'XML' })
  ).toMatchObject({ ok: false })
  expect(idea.revisions).toEqual([])
})

test('extraction and answer confirmation reject agent-authored answer evidence', async () => {
  let idea = await prepareDraft('Agent answer')
  idea = await command({
    action: 'question',
    ideaId: idea.id,
    text: 'Which format?',
    blocking: true
  })
  expect(
    await ideas.request({
      action: 'extract',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0]
    })
  ).toMatchObject({ ok: false })
  const reply = await conversations.request({
    action: 'read',
    conversationId: idea.conversationIds[0]
  })
  if (!reply.ok || !reply.conversation) throw new Error('Missing discussion')
  const turn = reply.conversation.turns[0]
  expect(
    await ideas.request({
      action: 'confirmAnswer',
      ideaId: idea.id,
      questionId: idea.questions[0].id,
      answer: 'Invented',
      sources: [
        {
          conversationId: reply.conversation.id,
          turnId: turn.id,
          messageId: turn.messages.find((message) => message.role === 'assistant')!.id
        }
      ]
    })
  ).toMatchObject({ ok: false })
  expect((await command({ action: 'state' })).questions[0].answer).toBeNull()
})

test('research chat names are unique within an Idea, including custom titles', async () => {
  let idea = await command({ action: 'create', objective: 'Explore local task storage' })
  expect(idea.title).toBe('Explore local task storage')
  idea = await command({ action: 'focus', ideaId: idea.id })
  idea = await command({ action: 'focus', ideaId: idea.id, title: 'Research chat 2' })
  idea = await command({ action: 'focus', ideaId: idea.id })
  idea = await command({ action: 'focus', ideaId: idea.id, title: 'Research chat 2' })
  const titles = await Promise.all(
    idea.conversationIds.slice(1).map(async (conversationId) => {
      const reply = await conversations.request({ action: 'read', conversationId })
      if (!reply.ok || !reply.conversation) throw new Error('Missing discussion')
      expect(reply.conversation.titleIsCustom).toBe(true)
      return reply.conversation.title
    })
  )
  expect(titles).toEqual([
    'Research chat 1',
    'Research chat 2',
    'Research chat 3',
    'Research chat 2 1'
  ])
})

test('fallback generation is cancellable, rejects concurrent generation, and preserves artifacts', async () => {
  let idea = await prepareDraft('Cancelled generation')
  idea = await command({
    action: 'draft',
    ideaId: idea.id,
    baseRevisionId: null,
    content: specification()
  })
  await conversations.context.sessions.get(idea.conversationIds[0])?.flush()
  let ready!: () => void
  const started = new Promise<void>((resolve) => {
    ready = resolve
  })
  const send = RuntimeConversation.prototype.send
  jest.spyOn(RuntimeConversation.prototype, 'send').mockImplementation(async function (...args) {
    await send.apply(this, args)
    if (args[0].startsWith('Draft an Idea specification')) ready()
  })
  const before = await persistence.load()
  const request = {
    action: 'generate' as const,
    ideaId: idea.id,
    conversationId: idea.conversationIds[0],
    baseRevisionId: idea.revisions[0].id
  }
  const pending = ideas.request(request)
  await started
  expect(
    await ideas.request({
      action: 'extract',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0]
    })
  ).toMatchObject({ ok: true })
  expect(await ideas.request(request)).toMatchObject({
    ok: false,
    error: expect.stringContaining('already active')
  })
  expect(await ideas.request({ action: 'cancelGeneration', ideaId: idea.id })).toMatchObject({
    ok: true
  })
  expect(await pending).toMatchObject({ ok: false, error: expect.stringContaining('cancelled') })
  expect(await persistence.load()).toEqual(before)
})

test.each(['Valid breakdown', 'Cyclic breakdown'])(
  'runtime breakdown validates reviewed requirements and code blockers: %s',
  async (title) => {
    let idea = await prepareDraft(title)
    idea = await command({
      action: 'draft',
      ideaId: idea.id,
      baseRevisionId: null,
      content: specification()
    })
    const revisionId = idea.revisions[0].id
    expect(
      await ideas.request({
        action: 'generateBreakdown',
        ideaId: idea.id,
        conversationId: idea.conversationIds[0],
        revisionId,
        baseBreakdownId: null
      })
    ).toMatchObject({ ok: false, error: expect.stringContaining('Review') })
    idea = await command({ action: 'review', ideaId: idea.id, revisionId })
    const before = await persistence.load()
    const generated = await ideas.request({
      action: 'generateBreakdown',
      ideaId: idea.id,
      conversationId: idea.conversationIds[0],
      revisionId,
      baseBreakdownId: null
    })
    if (title === 'Cyclic breakdown') {
      expect(generated).toMatchObject({ ok: false, error: expect.stringContaining('itself') })
      expect(await persistence.load()).toEqual(before)
    } else {
      expect(generated).toMatchObject({
        ok: true,
        ideas: [
          {
            breakdowns: [
              {
                content: {
                  tickets: [
                    { requirementIds: [idea.revisions[0].content.requirements[0].id], blockers: [] }
                  ]
                }
              }
            ]
          }
        ]
      })
    }
  }
)
