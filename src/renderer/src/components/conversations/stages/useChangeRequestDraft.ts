import { useEffect, useSyncExternalStore } from 'react'
import type { ConversationAPI } from '../../../../../shared/conversations.ts'
import type { DraftsAPI } from '../../../../../shared/drafts.ts'
import {
  appendChangeRequestText,
  buildChangeRequestDraft,
  CHANGE_REQUEST_MAX_LENGTH,
  ChangeRequestController,
  changeRequestDraftKey,
  changeRequestOwner,
  parseChangeRequestDraft,
  type ChangeRequestControlsSnapshot,
  type ChangeRequestDraftOwner,
  type ChangeRequestSnapshot,
  type ChangeRequestStatusSnapshot
} from './ChangeRequestController.ts'

export {
  appendChangeRequestText,
  changeRequestDraftKey,
  changeRequestOwner,
  type ChangeRequestControlsSnapshot,
  type ChangeRequestDraftOwner,
  type ChangeRequestSnapshot,
  type ChangeRequestStatusSnapshot
}

const controllers = new Map<string, ChangeRequestController>()
let unsubscribeDraftsChanged: (() => void) | null = null

function ensureDraftSubscription(draftsApi: DraftsAPI): void {
  if (unsubscribeDraftsChanged) return
  unsubscribeDraftsChanged = draftsApi.onChanged(({ drafts }) => {
    for (const controller of controllers.values()) controller.syncFromExternal(drafts)
  })
}

export function getChangeRequestController(
  owner: ChangeRequestDraftOwner,
  draftsApi: DraftsAPI = window.api.drafts,
  conversationsApi: Pick<ConversationAPI, 'request'> = window.api.conversations
): ChangeRequestController {
  ensureDraftSubscription(draftsApi)
  let controller = controllers.get(owner.conversationId)
  if (!controller) {
    controller = new ChangeRequestController(owner, draftsApi, conversationsApi)
    controllers.set(owner.conversationId, controller)
  } else {
    controller.updateOwner(owner)
  }
  return controller
}

/** Resets cached controllers; intended for tests only. */
export function resetChangeRequestControllers(): void {
  controllers.clear()
  unsubscribeDraftsChanged?.()
  unsubscribeDraftsChanged = null
}

/**
 * Adds text (such as line comments) to the saved change-request draft of a Review Conversation
 * without overwriting existing typed text or starting any model Turn.
 */
export async function appendToChangeRequestDraft(
  owner: ChangeRequestDraftOwner,
  addition: string,
  draftsApi: DraftsAPI = window.api.drafts
): Promise<string> {
  const existing = controllers.get(owner.conversationId)
  if (existing) {
    existing.updateOwner(owner)
    return existing.appendText(addition)
  }
  const key = changeRequestDraftKey(owner.conversationId)
  const readReply = await draftsApi.request({ action: 'read', key })
  const saved = readReply.ok && readReply.draft ? readReply.draft : null
  const current = parseChangeRequestDraft(saved?.value)
  const currentText = current?.text ?? ''
  const nextText = appendChangeRequestText(currentText, addition).slice(
    0,
    CHANGE_REQUEST_MAX_LENGTH
  )
  if (nextText === currentText) return currentText
  const draft = buildChangeRequestDraft(owner, {
    text: nextText,
    context: current?.context ?? []
  })
  if (!draft) return currentText
  const expectedUpdatedAt = saved?.updatedAt ?? null
  const saveReply = await draftsApi.request({ action: 'save', draft, expectedUpdatedAt })
  if (!saveReply.ok && saveReply.conflict && saveReply.draft) {
    const latest = parseChangeRequestDraft(saveReply.draft.value)
    const mergedText = appendChangeRequestText(latest?.text ?? '', addition).slice(
      0,
      CHANGE_REQUEST_MAX_LENGTH
    )
    const retryDraft = buildChangeRequestDraft(owner, {
      text: mergedText,
      context: latest?.context ?? []
    })
    if (retryDraft) {
      await draftsApi.request({
        action: 'save',
        draft: retryDraft,
        expectedUpdatedAt: saveReply.draft.updatedAt
      })
      return mergedText
    }
  }
  return nextText
}

/** Subscribes to whether this Review has an unsent change-request draft or active drafting. */
export function useChangeRequestStatus(
  owner: ChangeRequestDraftOwner
): ChangeRequestStatusSnapshot {
  const controller = getChangeRequestController(owner)
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getStatusSnapshot)
  useEffect(() => {
    void controller.ensureLoaded()
    const onPageHide = (): void => {
      void controller.flush()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [controller])
  return snapshot
}

/** Connects a component to the durable change-request controller for one Review Conversation. */
export function useChangeRequestDraft(owner: ChangeRequestDraftOwner): {
  controller: ChangeRequestController
  controls: ChangeRequestControlsSnapshot
} {
  const controller = getChangeRequestController(owner)
  const controls = useSyncExternalStore(controller.subscribe, controller.getControlsSnapshot)
  useEffect(() => {
    void controller.ensureLoaded()
    const onPageHide = (): void => {
      void controller.flush()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [controller])
  return { controller, controls }
}

/** Subscribes only to the text field of a change-request controller so typing stays tightly bound. */
export function useChangeRequestText(controller: ChangeRequestController): string {
  return useSyncExternalStore(controller.subscribe, () => controller.getSnapshot().text)
}
