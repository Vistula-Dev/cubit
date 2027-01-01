import type { ContextChip } from '../../src/shared/contextChips'
import type {
  Conversation,
  ConversationAPI,
  ConversationReply,
  ConversationRequest
} from '../../src/shared/conversations'
import type {
  Draft,
  DraftReply,
  DraftRequest,
  DraftsAPI,
  DraftsChangedEvent,
  DraftSummary
} from '../../src/shared/drafts'
import {
  appendChangeRequestText,
  ChangeRequestController,
  changeRequestDraftKey
} from '../../src/renderer/src/components/conversations/stages/ChangeRequestController'
import {
  appendToChangeRequestDraft,
  getChangeRequestController,
  resetChangeRequestControllers
} from '../../src/renderer/src/components/conversations/stages/useChangeRequestDraft'

const conversationId = '11111111-1111-4111-8111-111111111111'
const projectId = '22222222-2222-4222-8222-222222222222'
const workItemId = '33333333-3333-4333-8333-333333333333'
const owner = { conversationId, projectId, workItemId, title: 'Time zone fix - Change request' }

function toSummary(draft: Draft): DraftSummary {
  return {
    key: draft.key,
    kind: draft.kind,
    title: draft.title,
    ...(draft.projectId ? { projectId: draft.projectId } : {}),
    ...(draft.workItemId ? { workItemId: draft.workItemId } : {}),
    ...(draft.ideaId ? { ideaId: draft.ideaId } : {}),
    ...(draft.conversationId ? { conversationId: draft.conversationId } : {}),
    ...(draft.attachmentIds ? { attachmentIds: draft.attachmentIds } : {}),
    baseRevision: draft.baseRevision,
    updatedAt: draft.updatedAt
  }
}

function createMemoryDrafts(): {
  api: DraftsAPI
  stored: Map<string, Draft>
  emitChanged: () => void
} {
  const stored = new Map<string, Draft>()
  const listeners = new Set<(event: DraftsChangedEvent) => void>()
  const emitChanged = (): void => {
    const drafts = [...stored.values()].map(toSummary)
    for (const listener of listeners) listener({ drafts })
  }
  const api: DraftsAPI = {
    request: async <Request extends DraftRequest>(
      request: Request
    ): Promise<DraftReply<Request['action']>> => {
      switch (request.action) {
        case 'list':
          return {
            ok: true,
            drafts: [...stored.values()].map(toSummary)
          } as DraftReply<Request['action']>
        case 'read':
          return {
            ok: true,
            draft: stored.get(request.key) ?? null
          } as DraftReply<Request['action']>
        case 'save': {
          const existing = stored.get(request.draft.key)
          if (
            existing &&
            request.expectedUpdatedAt !== undefined &&
            request.expectedUpdatedAt !== existing.updatedAt
          ) {
            return {
              ok: false,
              error: 'Draft changed in another window.',
              conflict: true,
              draft: existing
            } as DraftReply<Request['action']>
          }
          const saved: Draft = {
            ...request.draft,
            updatedAt: new Date(Date.now() + stored.size + 1).toISOString()
          }
          stored.set(saved.key, saved)
          emitChanged()
          return { ok: true, draft: saved } as DraftReply<Request['action']>
        }
        case 'remove':
          stored.delete(request.key)
          emitChanged()
          return { ok: true } as DraftReply<Request['action']>
      }
    },
    onChanged: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  return { api, stored, emitChanged }
}

function createConversationsMock(
  handler: (request: ConversationRequest) => Promise<ConversationReply>
): {
  api: Pick<ConversationAPI, 'request'>
  requests: ConversationRequest[]
} {
  const requests: ConversationRequest[] = []
  return {
    requests,
    api: {
      request: async <Request extends ConversationRequest>(
        request: Request
      ): Promise<ConversationReply<Request['action']>> => {
        requests.push(request)
        return (await handler(request)) as ConversationReply<Request['action']>
      }
    }
  }
}

beforeEach(() => {
  resetChangeRequestControllers()
})

test('opening and loading a controller makes no provider request and restores saved drafts', async () => {
  const drafts = createMemoryDrafts()
  const conversations = createConversationsMock(async () => ({ ok: true }))
  const first = new ChangeRequestController(owner, drafts.api, conversations.api)
  await first.ensureLoaded()
  expect(conversations.requests).toEqual([])
  expect(first.getSnapshot().text).toBe('')

  first.setText('Use the system time zone.')
  await first.flush()
  expect(drafts.stored.get(changeRequestDraftKey(conversationId))?.value).toEqual({
    text: 'Use the system time zone.'
  })

  const restarted = new ChangeRequestController(owner, drafts.api, conversations.api)
  await restarted.ensureLoaded()
  expect(restarted.getSnapshot().text).toBe('Use the system time zone.')
  expect(restarted.getSnapshot().hasDraft).toBe(true)
  expect(conversations.requests).toEqual([])
})

test('drafting populates an empty editor, and offers Replace or Add below when text exists', async () => {
  const drafts = createMemoryDrafts()
  const conversations = createConversationsMock(async (request) => {
    if (request.action === 'generateReviewChanges') {
      return { ok: true, implementationChangePrompt: 'Generated finding fix.' }
    }
    return { ok: true }
  })
  const controller = new ChangeRequestController(owner, drafts.api, conversations.api)
  await controller.startDrafting()
  expect(controller.getSnapshot().text).toBe('Generated finding fix.')
  expect(controller.getSnapshot().pendingGeneratedDraft).toBeNull()

  controller.setText('Keep existing format.')
  await controller.flush()
  await controller.startDrafting()
  expect(controller.getSnapshot().text).toBe('Keep existing format.')
  expect(controller.getSnapshot().pendingGeneratedDraft).toBe('Generated finding fix.')

  controller.acceptGeneratedDraft('append')
  expect(controller.getSnapshot().text).toBe('Keep existing format.\n\nGenerated finding fix.')
  expect(controller.getSnapshot().pendingGeneratedDraft).toBeNull()

  await controller.startDrafting()
  controller.acceptGeneratedDraft('replace')
  expect(controller.getSnapshot().text).toBe('Generated finding fix.')
})

test('stopping drafting calls cancelReviewChanges and keeps typed text untouched', async () => {
  const drafts = createMemoryDrafts()
  let resolveGenerate!: (reply: ConversationReply) => void
  const conversations = createConversationsMock(async (request) => {
    if (request.action === 'generateReviewChanges') {
      return new Promise<ConversationReply>((resolve) => {
        resolveGenerate = resolve
      })
    }
    if (request.action === 'cancelReviewChanges') {
      resolveGenerate({ ok: false, error: 'Change prompt generation cancelled.' })
      return { ok: true }
    }
    return { ok: true }
  })

  const controller = new ChangeRequestController(owner, drafts.api, conversations.api)
  controller.setText('Typed before stopping.')
  await controller.ensureLoaded()
  const drafting = controller.startDrafting()
  await Promise.resolve()
  expect(controller.getSnapshot().drafting).toBe(true)

  await controller.stopDrafting()
  await drafting
  expect(conversations.requests.map((r) => r.action)).toEqual([
    'generateReviewChanges',
    'cancelReviewChanges'
  ])
  expect(controller.getSnapshot()).toMatchObject({
    text: 'Typed before stopping.',
    drafting: false,
    draftError: null,
    draftNotice: 'Drafting stopped. Your text was kept.'
  })
})

test('appendToChangeRequestDraft appends text both with and without an active controller', async () => {
  const drafts = createMemoryDrafts()
  expect(appendChangeRequestText('', '  First comment  ')).toBe('First comment')
  expect(appendChangeRequestText('First comment', 'Second comment')).toBe(
    'First comment\n\nSecond comment'
  )

  const standalone = await appendToChangeRequestDraft(
    owner,
    'src/date.ts:12 - Handle UTC offset.',
    drafts.api
  )
  expect(standalone).toBe('src/date.ts:12 - Handle UTC offset.')

  const conversations = createConversationsMock(async () => ({ ok: true }))
  const mounted = getChangeRequestController(owner, drafts.api, conversations.api)
  await mounted.ensureLoaded()
  expect(mounted.getSnapshot().text).toBe('src/date.ts:12 - Handle UTC offset.')

  const combined = await appendToChangeRequestDraft(
    owner,
    'src/date.ts:24 - Preserve midnight boundary.',
    drafts.api
  )
  expect(combined).toBe(
    'src/date.ts:12 - Handle UTC offset.\n\nsrc/date.ts:24 - Preserve midnight boundary.'
  )
  expect(mounted.getSnapshot().text).toBe(combined)
  expect(conversations.requests).toEqual([])
})

test('discard clears and removes the draft, restore brings it back, and send clears on success', async () => {
  const drafts = createMemoryDrafts()
  const implementation = { id: '44444444-4444-4444-8444-444444444444' } as Conversation
  const conversations = createConversationsMock(async (request) => {
    if (request.action === 'applyReviewChanges') {
      return { ok: true, conversation: implementation }
    }
    return { ok: true }
  })

  const controller = new ChangeRequestController(owner, drafts.api, conversations.api)
  controller.setText('Fix the timezone conversion.')
  await controller.flush()
  expect(drafts.stored.size).toBe(1)

  await controller.discard()
  expect(controller.getSnapshot().text).toBe('')
  expect(drafts.stored.size).toBe(0)

  await controller.restore({ text: 'Fix the timezone conversion.', context: [] })
  expect(controller.getSnapshot().text).toBe('Fix the timezone conversion.')
  expect(drafts.stored.size).toBe(1)

  const sent = await controller.send()
  expect(sent).toBe(implementation)
  expect(controller.getSnapshot().text).toBe('')
  expect(drafts.stored.size).toBe(0)
})

const log: ContextChip = {
  id: 'log-1',
  kind: 'quote',
  label: 'Failed check: build',
  source: { title: 'GitHub · #42 · build', url: 'https://github.com/octocat/repo/runs/7' },
  parts: [{ text: 'expected "New text"' }]
}

test('an attached problem keeps typed text, survives a restart and is sent apart from it', async () => {
  const drafts = createMemoryDrafts()
  const conversations = createConversationsMock(async () => ({
    ok: true,
    conversation: { id: '44444444-4444-4444-8444-444444444444' } as Conversation
  }))
  const first = new ChangeRequestController(owner, drafts.api, conversations.api)
  first.setText('Keep the old format.')
  await first.attach(log, 'Fix the failed check.')
  // A second click brings the newer log instead of a copy.
  const newer = { ...log, id: 'log-2', parts: [{ text: 'expected "Newer text"' }] }
  await first.attach(newer, 'Fix the failed check.')
  expect(conversations.requests).toEqual([])

  const restarted = new ChangeRequestController(owner, drafts.api, conversations.api)
  await restarted.ensureLoaded()
  expect(restarted.getSnapshot()).toMatchObject({
    text: 'Keep the old format.\n\nFix the failed check.',
    context: [newer]
  })
  await restarted.send()
  expect(conversations.requests).toEqual([
    {
      action: 'applyReviewChanges',
      conversationId,
      prompt: 'Keep the old format.\n\nFix the failed check.',
      context: [newer]
    }
  ])
  expect(restarted.getSnapshot()).toMatchObject({ text: '', context: [] })
  expect(drafts.stored.size).toBe(0)
})

test('without the removed log only the own text is sent', async () => {
  const drafts = createMemoryDrafts()
  const conversations = createConversationsMock(async () => ({ ok: false, error: 'Busy' }))
  const controller = new ChangeRequestController(owner, drafts.api, conversations.api)
  await controller.attach(log, 'Fix the failed check.')
  await controller.removeContext(log.id)
  controller.setText('Update the snapshot.')
  await controller.send()
  expect(conversations.requests).toEqual([
    { action: 'applyReviewChanges', conversationId, prompt: 'Update the snapshot.' }
  ])
})

test('text added from elsewhere keeps the attached content', async () => {
  const drafts = createMemoryDrafts()
  const conversations = createConversationsMock(async () => ({ ok: true }))
  const controller = new ChangeRequestController(owner, drafts.api, conversations.api)
  await controller.attach(log, 'Fix the failed check.')
  await appendToChangeRequestDraft(owner, 'Line comment.', drafts.api)
  expect(drafts.stored.get(changeRequestDraftKey(conversationId))?.value).toEqual({
    text: 'Fix the failed check.\n\nLine comment.',
    context: [log]
  })
})
