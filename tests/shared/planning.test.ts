import assert from 'node:assert/strict'
import test from 'node:test'
import { conversationSchema } from '../../src/shared/conversations.ts'
import { implementationPlanSections } from '../../src/shared/workItems/implementationPlan.ts'
import { workItemSchema } from '../../src/shared/projects.ts'
import {
  canContinuePlanning,
  extractImplementationPlan,
  getPlanningMessage,
  getPlanningProposal,
  getAcceptedPlans,
  isPlanningEstimatePending
} from '../../src/shared/workItems/planning.ts'
import { createWorkItemTimelineEntry } from '../../src/shared/workItems/workItemTimeline.ts'
import { getWorkItemLifecycle } from '../../src/shared/workItems/workItemLifecycle.ts'
import { executionInputSchema } from '../../src/shared/ideas/executionInput.ts'
import { emptySkillMethod } from '../../src/shared/skillMethods.ts'

const target = { providerId: 'codex', modelId: 'model', effort: null } as const
const plan = implementationPlanSections
  .map((heading) => `## ${heading}\n\nConcrete ${heading} content.`)
  .join('\n\n')

function fixture(): {
  workItem: ReturnType<typeof workItemSchema.parse>
  conversation: ReturnType<typeof conversationSchema.parse>
  addPlan: (content: string) => string
} {
  const now = new Date().toISOString()
  const workItem = workItemSchema.parse({
    id: crypto.randomUUID(),
    projectId: crypto.randomUUID(),
    name: 'Work',
    description: 'Description',
    assistanceMode: true,
    ordering: 0,
    timeline: [createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })]
  })
  const conversation = conversationSchema.parse({
    id: crypto.randomUUID(),
    projectId: workItem.projectId,
    title: 'Work',
    titleIsCustom: true,
    workItemId: workItem.id,
    turns: [],
    selectedTurnId: null,
    status: 'completed',
    error: null,
    createdAt: now,
    updatedAt: now,
    provider: { threadId: null, turnId: null }
  })
  const addPlan = (content: string): string => {
    const id = crypto.randomUUID()
    conversation.turns.push({
      id,
      messages: [],
      activities: [],
      promptOrigin: 'user',
      attachmentNames: [],
      attachmentMimeTypes: [],
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      runId: null,
      prompt: 'Plan',
      assistantText: content
    })
    return id
  }
  return { workItem, conversation, addPlan }
}

test('recognizes complete plan proposals, excluding questions, incomplete plans and fenced examples', () => {
  assert.equal(extractImplementationPlan('Which approach do you prefer?'), null)
  assert.equal(extractImplementationPlan('## Scope\n\nIncomplete'), null)
  assert.equal(extractImplementationPlan(`Here is the plan:\n\n${plan}`), plan)
  const missingTrailingAssumptions = plan.slice(0, plan.lastIndexOf('\n\n## Assumptions'))
  assert.equal(
    extractImplementationPlan(missingTrailingAssumptions),
    `${missingTrailingAssumptions}\n\n## Assumptions`
  )
  assert.equal(extractImplementationPlan(`\`\`\`md\n${plan}\n\`\`\``), null)
  assert.equal(
    extractImplementationPlan('## Scope\n\nAbsurd task.', true),
    '## Scope\n\nAbsurd task.'
  )
})

test('acceptance versions hide identical proposals and allow a changed plan to be accepted again', () => {
  const { workItem, conversation, addPlan } = fixture()
  const id = addPlan(plan)
  assert.deepEqual(getPlanningProposal(conversation, workItem), { id, content: plan })
  workItem.timeline.push(
    createWorkItemTimelineEntry({
      type: 'implementation_plan_accepted',
      description: 'Accepted.',
      payload: { content: plan, proposalId: id, version: 1 }
    })
  )
  assert.equal(getPlanningProposal(conversation, workItem), null)
  addPlan(plan)
  assert.equal(getPlanningProposal(conversation, workItem), null)
  const revised = `${plan}\n\nRevised assumption.`
  const revisedId = addPlan(revised)
  assert.deepEqual(getPlanningProposal(conversation, workItem), { id: revisedId, content: revised })
  assert.equal(getAcceptedPlans(workItem)[0].content, plan)
  assert.equal(getWorkItemLifecycle(workItem.timeline), 'planning')
})

test('only explicit requests make the estimate pending, while failures stay in planning', () => {
  const { workItem } = fixture()
  assert.equal(isPlanningEstimatePending(workItem), false)
  assert.equal(canContinuePlanning(workItem), false)
  workItem.timeline.push(
    createWorkItemTimelineEntry({
      type: 'planning_requested',
      description: 'Requested.',
      payload: { estimateTarget: target, planningTarget: target }
    })
  )
  assert.equal(isPlanningEstimatePending(workItem), true)
  assert.equal(getWorkItemLifecycle(workItem.timeline), 'planning')
  workItem.timeline.push(
    createWorkItemTimelineEntry({
      type: 'planning_failed',
      description: 'Failed.',
      payload: { message: 'Unavailable.' }
    })
  )
  assert.equal(isPlanningEstimatePending(workItem), false)
  assert.equal(getWorkItemLifecycle(workItem.timeline), 'planning')
})

test('reset keeps saved history but hides previous proposals', () => {
  const { workItem, conversation, addPlan } = fixture()
  const id = addPlan(plan)
  workItem.timeline.push(
    createWorkItemTimelineEntry({
      type: 'implementation_plan_accepted',
      description: 'Accepted.',
      payload: { content: plan, proposalId: id, version: 1 }
    })
  )
  addPlan(plan + '\nChanged proposal.')
  workItem.timeline.push(
    createWorkItemTimelineEntry(
      { type: 'moved_to_draft', description: 'Reset.' },
      new Date(Date.now() + 1000).toISOString()
    )
  )
  assert.equal(getPlanningProposal(conversation, workItem), null)
  assert.equal(getAcceptedPlans(workItem).length, 1)
  assert.equal(canContinuePlanning(workItem), false)
})

test('adopting specification inputs hides same-millisecond proposals and permits a fresh plan with unchanged wording', () => {
  const { workItem, conversation, addPlan } = fixture()
  const input = executionInputSchema.parse({
    id: crypto.randomUUID(),
    ideaId: crypto.randomUUID(),
    specificationRevisionId: crypto.randomUUID(),
    breakdownRevisionId: crypto.randomUUID(),
    ticket: {
      id: crypto.randomUUID(),
      title: 'Slice',
      objective: 'Goal',
      exclusions: '',
      acceptanceCriteria: ['Works'],
      requirementIds: [crypto.randomUUID()],
      decisionIds: [],
      blockers: []
    },
    problem: 'Problem',
    intendedBehavior: 'Behavior',
    constraints: '',
    nonGoals: '',
    requirements: [],
    decisions: [],
    methods: {
      planning: emptySkillMethod('planning'),
      implementation: emptySkillMethod('implementation')
    },
    blockerWorkItemIds: [],
    createdAt: new Date().toISOString()
  })
  workItem.executionInput = input
  const old = addPlan(plan)
  conversation.turns[0].executionInput = { ...input, id: crypto.randomUUID() }
  workItem.timeline.push(
    createWorkItemTimelineEntry({
      type: 'implementation_plan_accepted',
      description: 'Previously accepted.',
      payload: { content: plan, proposalId: old, version: 1 }
    })
  )
  workItem.timeline.push(
    createWorkItemTimelineEntry(
      { type: 'moved_to_draft', description: 'Changed scope adopted.' },
      conversation.turns[0].createdAt
    )
  )
  assert.equal(getPlanningProposal(conversation, workItem), null)
  const fresh = addPlan(plan)
  conversation.turns[1].executionInput = input
  assert.deepEqual(getPlanningProposal(conversation, workItem), { id: fresh, content: plan })
  assert.equal(getAcceptedPlans(workItem).length, 1)
})

test('planning messages show confirmations while plan Markdown remains a separate artifact', () => {
  const { workItem, conversation, addPlan } = fixture()
  const id = addPlan('I have created the implementation plan.')
  conversation.turns[0].implementationPlan = plan
  assert.deepEqual(getPlanningProposal(conversation, workItem), { id, content: plan })
  assert.equal(getPlanningMessage(conversation.turns[0]), 'I have created the implementation plan.')
  assert.equal(
    getPlanningMessage({ assistantText: `I have updated the plan.\n\n${plan}`, status: 'active' }),
    'I have updated the plan.'
  )
  assert.equal(
    getPlanningMessage({ assistantText: '## Scope\n\nPartial plan', status: 'active' }),
    ''
  )
  assert.equal(
    getPlanningMessage({ assistantText: plan, status: 'completed' }),
    'Implementation plan created.'
  )
  for (const status of ['completed', 'failed', 'interrupted'] as const) {
    const incomplete = 'I wrote a plan.\n\n## Scope\n\nMissing required sections.'
    assert.equal(getPlanningMessage({ assistantText: incomplete, status }), incomplete)
  }
  assert.equal(
    getPlanningMessage({ assistantText: 'What should this feature do?', status: 'completed' }),
    'What should this feature do?'
  )
})
