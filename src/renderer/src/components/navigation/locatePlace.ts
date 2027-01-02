import type { Place } from '../../../../shared/place'
import type { TabContent } from '../../models/workbenchTabs'
import { ideaTabKeys } from '../ideas/ideaViewProps'
import { preferenceFields } from '../settings/preferenceFields'
import {
  conversationStore,
  ideaStore,
  projectStore,
  workItemStore
} from '../workbench/entityStores'
import type { PlaceLocation } from './PlaceRequests'

type PlaceOf<Kind extends Place['kind']> = Extract<Place, { kind: Kind }>
type ConversationPlace = PlaceOf<'message' | 'activity' | 'request' | 'finding' | 'retry'>

/** The tab with a Conversation, which for the discussions of an Idea is the Idea. */
function conversationTab(
  conversationId: string,
  projectId: string | null
): Pick<PlaceLocation, 'content' | 'tabValues'> {
  const idea = ideaStore
    .getSnapshot()
    .find(({ conversationIds }) => conversationIds.includes(conversationId))
  if (!idea) return { content: { kind: 'conversation', entityId: conversationId, projectId } }
  return {
    content: { kind: 'idea', entityId: idea.id },
    tabValues: { [ideaTabKeys.conversation]: conversationId, [ideaTabKeys.view]: 'discussion' }
  }
}

async function locateInConversation(place: ConversationPlace): Promise<PlaceLocation> {
  const { conversationId } = place
  const reply = await window.api.conversations
    .request({ action: 'read', conversationId })
    .catch(() => null)
  if (!reply?.ok) {
    // The tab shows why the Conversation could not be read, and the jump waits for it.
    const listed = conversationStore.get(conversationId)
    return listed
      ? { ...conversationTab(conversationId, listed.projectId), exists: true }
      : { content: null, exists: false }
  }
  const { conversation } = reply
  if (!conversation) {
    const { content } = conversationTab(conversationId, null)
    return { content: content?.kind === 'idea' ? content : null, exists: false }
  }
  if (place.kind === 'retry')
    return {
      ...conversationTab(conversationId, conversation.projectId),
      conversation,
      exists: true
    }
  const turn = conversation.turns.find(({ id }) => id === place.turnId)
  const exists =
    place.kind === 'message'
      ? turn?.messages.some(({ id }) => id === place.messageId)
      : place.kind === 'finding'
        ? !!turn // Findings of a Turn have no records of their own yet.
        : turn?.activities.some(({ id }) => id === place.activityId)
  return {
    ...conversationTab(conversationId, conversation.projectId),
    conversation,
    exists: !!exists
  }
}

function projectTab(projectId: string): TabContent | null {
  return projectStore.get(projectId) ? { kind: 'project', entityId: projectId } : null
}

function locateInProject(place: PlaceOf<'fileLine' | 'pullRequest'>): PlaceLocation {
  const project = projectTab(place.projectId)
  if (!place.workItemId) return { content: project, exists: !!project }
  return workItemStore.get(place.workItemId)
    ? { content: { kind: 'workItem', entityId: place.workItemId }, exists: true }
    : { content: project, exists: false }
}

function locateCheck({ workItemId, checkId }: PlaceOf<'check'>): PlaceLocation {
  const workItem = workItemStore.get(workItemId)
  if (!workItem) return { content: null, exists: false }
  return {
    content: { kind: 'workItem', entityId: workItemId },
    exists: workItem.timeline.some(
      (event) =>
        (event.type === 'check_failed' || event.type === 'check_successful') &&
        event.payload.checkId === checkId
    )
  }
}

function locateInIdea(place: PlaceOf<'requirement' | 'ticket'>): PlaceLocation {
  const idea = ideaStore.get(place.ideaId)
  if (!idea) return { content: null, exists: false }
  const exists =
    place.kind === 'ticket'
      ? idea.breakdowns?.some(({ content }) =>
          content.tickets.some(({ id }) => id === place.ticketId)
        )
      : idea.revisions
          .find(({ id }) => id === place.revisionId)
          ?.content.requirements.some(({ id }) => id === place.requirementId)
  return {
    content: { kind: 'idea', entityId: idea.id },
    tabValues: { [ideaTabKeys.view]: 'specification' },
    exists: !!exists
  }
}

/** Finds the tab for a place and whether the record it names still exists. */
export async function locatePlace(place: Place): Promise<PlaceLocation> {
  switch (place.kind) {
    case 'message':
    case 'activity':
    case 'request':
    case 'finding':
    case 'retry':
      return locateInConversation(place)
    case 'check':
      return locateCheck(place)
    case 'fileLine':
    case 'pullRequest':
      return locateInProject(place)
    case 'projectSettings': {
      const exists = !!projectStore.get(place.projectId)
      return {
        content: exists ? { kind: 'projectEditor', entityId: place.projectId } : null,
        exists
      }
    }
    case 'requirement':
    case 'ticket':
      return locateInIdea(place)
    case 'setting':
      return { content: null, exists: preferenceFields.some(({ key }) => key === place.key) }
  }
}
