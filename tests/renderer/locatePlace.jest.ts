import type { Conversation } from '../../src/shared/conversations'
import type { Idea } from '../../src/shared/ideas/ideas'
import type { Project } from '../../src/shared/projects'
import { locatePlace } from '../../src/renderer/src/components/navigation/locatePlace'
import {
  conversationStore,
  ideaStore,
  projectStore,
  workItemStore
} from '../../src/renderer/src/components/workbench/entityStores'
import type { WorkItem } from '../../src/renderer/src/models/WorkItem'

const conversation = {
  id: 'conversation',
  projectId: 'project',
  turns: [{ id: 'turn', messages: [{ id: 'message' }], activities: [{ id: 'activity' }] }]
} as Conversation
const inTurn = { conversationId: 'conversation', turnId: 'turn' }
const request = jest.fn()

beforeEach(() => {
  request.mockReset().mockResolvedValue({ ok: true, conversation })
  Object.assign(globalThis, { window: { api: { conversations: { request } } } })
  conversationStore.replace([])
  ideaStore.replace([])
  projectStore.replace([{ id: 'project' } as Project])
  workItemStore.replace([
    {
      id: 'workItem',
      timeline: [{ type: 'check_failed', payload: { checkId: 'check' } }]
    } as unknown as WorkItem
  ])
})

test('finds messages and activities of a saved Conversation', async () => {
  const content = { kind: 'conversation', entityId: 'conversation', projectId: 'project' }
  await expect(
    locatePlace({ kind: 'message', ...inTurn, messageId: 'message' })
  ).resolves.toMatchObject({ content, exists: true, conversation })
  await expect(
    locatePlace({ kind: 'request', ...inTurn, activityId: 'activity' })
  ).resolves.toMatchObject({ content, exists: true })
  await expect(
    locatePlace({ kind: 'message', ...inTurn, messageId: 'deleted' })
  ).resolves.toMatchObject({ content, exists: false })
})

test('finds the retry action of a saved Conversation', async () => {
  const place = { kind: 'retry', conversationId: 'conversation' } as const
  await expect(locatePlace(place)).resolves.toMatchObject({
    content: { kind: 'conversation', entityId: 'conversation', projectId: 'project' },
    exists: true,
    conversation
  })
  request.mockResolvedValue({ ok: true, conversation: null })
  await expect(locatePlace(place)).resolves.toEqual({ content: null, exists: false })
})

test('a Conversation of an Idea opens in the discussion of that Idea', async () => {
  ideaStore.replace([{ id: 'idea', conversationIds: ['conversation'] } as Idea])
  await expect(
    locatePlace({ kind: 'message', ...inTurn, messageId: 'message' })
  ).resolves.toMatchObject({
    content: { kind: 'idea', entityId: 'idea' },
    exists: true,
    tabValues: { 'idea-conversation': 'conversation', 'idea-view': 'discussion' }
  })
  request.mockResolvedValue({ ok: true, conversation: null })
  await expect(
    locatePlace({ kind: 'message', ...inTurn, messageId: 'message' })
  ).resolves.toMatchObject({ content: { kind: 'idea', entityId: 'idea' }, exists: false })
})

test('a Conversation that could not be read is not called missing while it is listed', async () => {
  request.mockRejectedValue(new Error('unavailable'))
  const place = { kind: 'message', ...inTurn, messageId: 'message' } as const
  await expect(locatePlace(place)).resolves.toEqual({ content: null, exists: false })
  conversationStore.replace([{ id: 'conversation', projectId: 'project' } as Conversation])
  await expect(locatePlace(place)).resolves.toMatchObject({
    content: { kind: 'conversation', entityId: 'conversation', projectId: 'project' },
    exists: true
  })
})

test('Work Item places open its tab, or the Project once the Work Item is gone', async () => {
  const workItem = { kind: 'workItem', entityId: 'workItem' }
  await expect(
    locatePlace({ kind: 'check', workItemId: 'workItem', checkId: 'check' })
  ).resolves.toEqual({ content: workItem, exists: true })
  await expect(
    locatePlace({ kind: 'check', workItemId: 'workItem', checkId: 'other' })
  ).resolves.toEqual({ content: workItem, exists: false })
  await expect(
    locatePlace({ kind: 'pullRequest', projectId: 'project', workItemId: 'deleted' })
  ).resolves.toEqual({ content: { kind: 'project', entityId: 'project' }, exists: false })
})

test('only settings with a control exist', async () => {
  await expect(locatePlace({ kind: 'setting', key: 'agents.maxConcurrentRuns' })).resolves.toEqual({
    content: null,
    exists: true
  })
  await expect(locatePlace({ kind: 'setting', key: 'models.recommendationKey' })).resolves.toEqual({
    content: null,
    exists: false
  })
})
