import { z } from 'zod'
import {
  contextChipMaxCount,
  contextChipSchema,
  type ContextChip
} from '../../../../../shared/contextChips.ts'
import type { Conversation, ConversationAPI } from '../../../../../shared/conversations.ts'
import {
  draftSchema,
  type Draft,
  type DraftSummary,
  type DraftsAPI
} from '../../../../../shared/drafts.ts'
import type { WorkItemData } from '../../../../../shared/projects.ts'
import type { DraftSaveState } from '../../drafts/DurableDraftController.ts'
import { SettleTimer } from '../../workbench/SettleTimer.ts'
import { unavailableMessage } from '../../../utils/useTrackedRequest.ts'

export const CHANGE_REQUEST_MAX_LENGTH = 100_000

const changeRequestDraftValueSchema = z.union([
  z
    .object({
      text: z.string().max(CHANGE_REQUEST_MAX_LENGTH),
      context: z.array(contextChipSchema).max(contextChipMaxCount).optional()
    })
    .strict(),
  z.string().max(CHANGE_REQUEST_MAX_LENGTH)
])

/** What the user asks for, with the content it quotes. */
export interface ChangeRequestContent {
  text: string
  context: ContextChip[]
}

export interface ChangeRequestDraftOwner {
  conversationId: string
  projectId?: string | null
  workItemId?: string | null
  title?: string
}

export interface ChangeRequestSnapshot extends ChangeRequestContent {
  hasDraft: boolean
  saveState: DraftSaveState
  drafting: boolean
  stoppingDraft: boolean
  draftError: string | null
  draftNotice: string | null
  pendingGeneratedDraft: string | null
  sending: boolean
  sendError: string | null
}

export interface ChangeRequestStatusSnapshot {
  hasDraft: boolean
  drafting: boolean
}

export interface ChangeRequestControlsSnapshot {
  context: ContextChip[]
  hasText: boolean
  hasDraftContent: boolean
  saveState: DraftSaveState
  drafting: boolean
  stoppingDraft: boolean
  draftError: string | null
  draftNotice: string | null
  pendingGeneratedDraft: string | null
  sending: boolean
  sendError: string | null
}

/** Whom the change request of a Review belongs to, wherever it is opened from. */
export function changeRequestOwner(
  conversationId: string,
  { id, projectId, name }: Pick<WorkItemData, 'id' | 'projectId' | 'name'>
): ChangeRequestDraftOwner {
  return { conversationId, projectId, workItemId: id, title: `${name} - Change request` }
}

export function changeRequestDraftKey(conversationId: string): string {
  return `changeRequest:${conversationId}`
}

export function appendChangeRequestText(current: string, addition: string): string {
  const trimmedAddition = addition.trim()
  if (!trimmedAddition) return current
  if (!current.trim()) return trimmedAddition
  return `${current.trimEnd()}\n\n${trimmedAddition}`
}

/** Adds quoted content, which replaces an earlier copy from the same source. */
function attachContext(current: readonly ContextChip[], chip: ContextChip): ContextChip[] {
  const sameSource = ({ label, source }: ContextChip): boolean =>
    label === chip.label && source.title === chip.source.title && source.url === chip.source.url
  return [...current.filter((other) => !sameSource(other)), chip].slice(-contextChipMaxCount)
}

export function parseChangeRequestDraft(value: unknown): ChangeRequestContent | null {
  const { data } = changeRequestDraftValueSchema.safeParse(value)
  if (data === undefined) return null
  return typeof data === 'string'
    ? { text: data, context: [] }
    : { text: data.text, context: data.context ?? [] }
}

export function buildChangeRequestDraft(
  owner: ChangeRequestDraftOwner,
  { text, context }: ChangeRequestContent
): Draft | null {
  const parsed = draftSchema.safeParse({
    key: changeRequestDraftKey(owner.conversationId),
    kind: 'message',
    title: owner.title?.trim() || 'Change request',
    ...(owner.projectId ? { projectId: owner.projectId } : {}),
    ...(owner.workItemId ? { workItemId: owner.workItemId } : {}),
    conversationId: owner.conversationId,
    value: { text, ...(context.length ? { context } : {}) },
    baseRevision: null,
    updatedAt: new Date().toISOString()
  })
  return parsed.success ? parsed.data : null
}

/**
 * Owns the durable draft, background drafting Turn, and sending state for one Review's change
 * request so closing the dialog preserves both typed text and in-flight drafting.
 */
export class ChangeRequestController {
  readonly conversationId: string
  readonly key: string
  private owner: ChangeRequestDraftOwner
  private readonly draftsApi: DraftsAPI
  private readonly conversationsApi: Pick<ConversationAPI, 'request'>
  private readonly timer = new SettleTimer(() => void this.persist())
  private readonly listeners = new Set<() => void>()
  private snapshot: ChangeRequestSnapshot
  private statusSnapshot: ChangeRequestStatusSnapshot
  private controlsSnapshot: ChangeRequestControlsSnapshot
  private knownUpdatedAt: string | null = null
  private dirty = false
  private hasEdited = false
  private loaded = false
  private loadPromise: Promise<void> | undefined
  private inFlightPromise: Promise<void> | undefined
  private draftRequestId = 0
  private cancelledRequestId: number | null = null

  constructor(
    owner: ChangeRequestDraftOwner,
    draftsApi: DraftsAPI,
    conversationsApi: Pick<ConversationAPI, 'request'>
  ) {
    this.conversationId = owner.conversationId
    this.key = changeRequestDraftKey(owner.conversationId)
    this.owner = { ...owner }
    this.draftsApi = draftsApi
    this.conversationsApi = conversationsApi
    this.snapshot = {
      text: '',
      context: [],
      hasDraft: false,
      saveState: 'saved',
      drafting: false,
      stoppingDraft: false,
      draftError: null,
      draftNotice: null,
      pendingGeneratedDraft: null,
      sending: false,
      sendError: null
    }
    this.statusSnapshot = { hasDraft: false, drafting: false }
    this.controlsSnapshot = {
      context: this.snapshot.context,
      hasText: false,
      hasDraftContent: false,
      saveState: 'saved',
      drafting: false,
      stoppingDraft: false,
      draftError: null,
      draftNotice: null,
      pendingGeneratedDraft: null,
      sending: false,
      sendError: null
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): ChangeRequestSnapshot => this.snapshot

  getStatusSnapshot = (): ChangeRequestStatusSnapshot => this.statusSnapshot

  getControlsSnapshot = (): ChangeRequestControlsSnapshot => this.controlsSnapshot

  updateOwner(owner: ChangeRequestDraftOwner): void {
    this.owner = {
      conversationId: this.conversationId,
      projectId: owner.projectId ?? this.owner.projectId,
      workItemId: owner.workItemId ?? this.owner.workItemId,
      title: owner.title ?? this.owner.title
    }
  }

  ensureLoaded(): Promise<void> {
    if (this.loaded) return Promise.resolve()
    if (this.loadPromise) return this.loadPromise
    const loading = this.draftsApi
      .request({ action: 'read', key: this.key })
      .then((reply) => {
        this.loaded = true
        if (!reply.ok) return
        if (!reply.draft) {
          this.knownUpdatedAt = null
          return
        }
        if (this.hasEdited) return
        this.knownUpdatedAt = reply.draft.updatedAt
        const content = parseChangeRequestDraft(reply.draft.value)
        if (content) this.updateSnapshot({ ...content, saveState: 'saved' })
      })
      .catch(() => {
        this.loaded = true
      })
      .finally(() => {
        if (this.loadPromise === loading) this.loadPromise = undefined
      })
    this.loadPromise = loading
    return loading
  }

  syncFromExternal(summaries: DraftSummary[]): void {
    if (this.dirty || this.inFlightPromise || this.timer.pending) return
    const summary = summaries.find((item) => item.key === this.key)
    if (!summary) {
      if (this.knownUpdatedAt !== null) {
        this.knownUpdatedAt = null
        this.updateSnapshot({ text: '', context: [], saveState: 'saved' })
      }
      return
    }
    if (summary.updatedAt === this.knownUpdatedAt) return
    void this.draftsApi
      .request({ action: 'read', key: this.key })
      .then((reply) => {
        if (this.dirty || this.inFlightPromise || this.timer.pending) return
        if (!reply.ok || !reply.draft) return
        this.knownUpdatedAt = reply.draft.updatedAt
        const content = parseChangeRequestDraft(reply.draft.value)
        if (content) this.updateSnapshot({ ...content, saveState: 'saved' })
      })
      .catch(() => undefined)
  }

  setText = (next: string): void => {
    const bounded = next.slice(0, CHANGE_REQUEST_MAX_LENGTH)
    if (bounded === this.snapshot.text) return
    this.hasEdited = true
    this.dirty = true
    this.updateSnapshot({ text: bounded, saveState: 'saving', sendError: null })
    this.timer.schedule()
  }

  appendText = async (addition: string): Promise<string> => {
    await this.ensureLoaded()
    const next = appendChangeRequestText(this.snapshot.text, addition).slice(
      0,
      CHANGE_REQUEST_MAX_LENGTH
    )
    if (next !== this.snapshot.text) {
      this.hasEdited = true
      this.dirty = true
      this.updateSnapshot({ text: next, saveState: 'saving', sendError: null })
      await this.flush()
    }
    return next
  }

  /** Quotes a problem below the request and adds what to do about it, unless it already says so. */
  attach = async (chip: ContextChip, instruction: string): Promise<void> => {
    await this.ensureLoaded()
    const { text, context } = this.snapshot
    await this.change({
      context: attachContext(context, chip),
      text: text.includes(instruction)
        ? text
        : appendChangeRequestText(text, instruction).slice(0, CHANGE_REQUEST_MAX_LENGTH)
    })
  }

  updateContext = (chip: ContextChip): void => {
    const context = this.snapshot.context.map((other) => (other.id === chip.id ? chip : other))
    this.markChanged({ context })
    this.timer.schedule()
  }

  removeContext = (id: string): Promise<void> =>
    this.change({ context: this.snapshot.context.filter((chip) => chip.id !== id) })

  flush = async (): Promise<void> => {
    if (this.timer.pending) {
      this.timer.cancel()
      await this.persist()
      return
    }
    if (this.dirty) {
      await this.persist()
      return
    }
    if (this.inFlightPromise) {
      await this.inFlightPromise
    }
  }

  discard = async (): Promise<void> => {
    this.timer.cancel()
    this.hasEdited = true
    this.dirty = true
    this.updateSnapshot({
      text: '',
      context: [],
      saveState: 'saving',
      pendingGeneratedDraft: null,
      draftError: null,
      draftNotice: null,
      sendError: null
    })
    await this.persist()
  }

  restore = async ({ text, context }: ChangeRequestContent): Promise<void> => {
    this.timer.cancel()
    this.hasEdited = true
    this.dirty = true
    this.updateSnapshot({
      text: text.slice(0, CHANGE_REQUEST_MAX_LENGTH),
      context,
      saveState: 'saving',
      draftError: null,
      draftNotice: null,
      sendError: null
    })
    await this.persist()
  }

  startDrafting = async (): Promise<void> => {
    if (this.snapshot.drafting || this.snapshot.sending) return
    await this.ensureLoaded()
    const requestId = ++this.draftRequestId
    this.cancelledRequestId = null
    this.updateSnapshot({
      drafting: true,
      stoppingDraft: false,
      draftError: null,
      draftNotice: null,
      pendingGeneratedDraft: null
    })
    let reply
    try {
      reply = await this.conversationsApi.request({
        action: 'generateReviewChanges',
        conversationId: this.conversationId
      })
    } catch {
      reply = { ok: false, error: unavailableMessage } as const
    }
    if (requestId !== this.draftRequestId) return
    if (this.cancelledRequestId === requestId) {
      this.cancelledRequestId = null
      this.updateSnapshot({
        drafting: false,
        stoppingDraft: false,
        draftError: null,
        draftNotice: 'Drafting stopped. Your text was kept.'
      })
      return
    }
    if (!reply.ok) {
      this.updateSnapshot({
        drafting: false,
        stoppingDraft: false,
        draftError: reply.error,
        draftNotice: null
      })
      return
    }
    const generated = reply.implementationChangePrompt
    if (!this.snapshot.text.trim()) {
      this.hasEdited = true
      this.dirty = true
      this.updateSnapshot({
        text: generated.slice(0, CHANGE_REQUEST_MAX_LENGTH),
        saveState: 'saving',
        drafting: false,
        stoppingDraft: false,
        draftError: null,
        draftNotice: null,
        pendingGeneratedDraft: null
      })
      await this.flush()
      return
    }
    this.updateSnapshot({
      drafting: false,
      stoppingDraft: false,
      draftError: null,
      draftNotice: null,
      pendingGeneratedDraft: generated
    })
  }

  stopDrafting = async (): Promise<void> => {
    if (!this.snapshot.drafting || this.snapshot.stoppingDraft) return
    this.cancelledRequestId = this.draftRequestId
    this.updateSnapshot({ stoppingDraft: true, draftError: null })
    try {
      await this.conversationsApi.request({
        action: 'cancelReviewChanges',
        conversationId: this.conversationId
      })
    } catch {
      // The pending generateReviewChanges call handles completion or failure.
    }
  }

  acceptGeneratedDraft = (mode: 'replace' | 'append'): void => {
    const generated = this.snapshot.pendingGeneratedDraft
    if (!generated) return
    const next =
      mode === 'replace' ? generated : appendChangeRequestText(this.snapshot.text, generated)
    this.hasEdited = true
    this.dirty = true
    this.updateSnapshot({
      text: next.slice(0, CHANGE_REQUEST_MAX_LENGTH),
      saveState: 'saving',
      pendingGeneratedDraft: null,
      draftNotice: null,
      sendError: null
    })
    void this.flush()
  }

  dismissGeneratedDraft = (): void => {
    if (this.snapshot.pendingGeneratedDraft === null) return
    this.updateSnapshot({ pendingGeneratedDraft: null })
  }

  send = async (): Promise<Conversation | null> => {
    if (this.snapshot.sending || this.snapshot.drafting || !this.snapshot.text.trim()) return null
    const { text: prompt, context } = this.snapshot
    this.updateSnapshot({ sending: true, sendError: null })
    let reply
    try {
      reply = await this.conversationsApi.request({
        action: 'applyReviewChanges',
        conversationId: this.conversationId,
        prompt,
        ...(context.length ? { context } : {})
      })
    } catch {
      reply = { ok: false, error: unavailableMessage } as const
    }
    if (!reply.ok) {
      this.updateSnapshot({ sending: false, sendError: reply.error })
      return null
    }
    this.updateSnapshot({ sending: false, sendError: null })
    await this.discard()
    return reply.conversation
  }

  private markChanged(content: Partial<ChangeRequestContent>): void {
    this.hasEdited = true
    this.dirty = true
    this.updateSnapshot({ ...content, saveState: 'saving', sendError: null })
  }

  private async change(content: Partial<ChangeRequestContent>): Promise<void> {
    this.markChanged(content)
    await this.flush()
  }

  private async persist(): Promise<void> {
    if (this.inFlightPromise) {
      await this.inFlightPromise
      if (this.dirty) await this.persist()
      return
    }
    if (!this.dirty) return
    const run = this.executePersist().finally(() => {
      if (this.inFlightPromise === run) this.inFlightPromise = undefined
    })
    this.inFlightPromise = run
    await run
  }

  private async executePersist(): Promise<void> {
    if (this.loadPromise) await this.loadPromise
    while (this.dirty) {
      const { text, context } = this.snapshot
      this.dirty = false
      if (!text && !context.length) {
        try {
          const reply = await this.draftsApi.request({ action: 'remove', key: this.key })
          if (reply.ok) {
            this.knownUpdatedAt = null
            if (!this.dirty) this.updateSnapshot({ saveState: 'saved' })
          } else {
            this.updateSnapshot({ saveState: 'failed' })
            return
          }
        } catch {
          this.updateSnapshot({ saveState: 'failed' })
          return
        }
        continue
      }

      const saved = await this.save({ text, context }, this.knownUpdatedAt)
      if (!saved) {
        this.updateSnapshot({ saveState: 'failed' })
        return
      }
      if (!this.dirty) {
        this.updateSnapshot({ saveState: 'saved' })
        return
      }
    }
  }

  private async save(
    content: ChangeRequestContent,
    expectedUpdatedAt: string | null
  ): Promise<boolean> {
    const draft = buildChangeRequestDraft(this.owner, content)
    if (!draft) return false
    try {
      const reply = await this.draftsApi.request({
        action: 'save',
        draft,
        expectedUpdatedAt
      })
      if (reply.ok) {
        this.knownUpdatedAt = reply.draft.updatedAt
        return true
      }
      if (reply.conflict && reply.draft) {
        this.knownUpdatedAt = reply.draft.updatedAt
        const retryDraft = buildChangeRequestDraft(this.owner, content)
        if (!retryDraft) return false
        const retried = await this.draftsApi.request({
          action: 'save',
          draft: retryDraft,
          expectedUpdatedAt: reply.draft.updatedAt
        })
        if (retried.ok) {
          this.knownUpdatedAt = retried.draft.updatedAt
          return true
        }
      }
      return false
    } catch {
      return false
    }
  }

  private updateSnapshot(patch: Partial<ChangeRequestSnapshot>): void {
    const next: ChangeRequestSnapshot = { ...this.snapshot, ...patch }
    const hasText = next.text.trim().length > 0
    next.hasDraft = hasText || next.context.length > 0
    this.snapshot = next
    if (
      this.statusSnapshot.hasDraft !== next.hasDraft ||
      this.statusSnapshot.drafting !== next.drafting
    ) {
      this.statusSnapshot = { hasDraft: next.hasDraft, drafting: next.drafting }
    }
    const hasDraftContent =
      next.text.length > 0 || next.context.length > 0 || next.pendingGeneratedDraft !== null
    if (
      this.controlsSnapshot.context !== next.context ||
      this.controlsSnapshot.hasText !== hasText ||
      this.controlsSnapshot.hasDraftContent !== hasDraftContent ||
      this.controlsSnapshot.saveState !== next.saveState ||
      this.controlsSnapshot.drafting !== next.drafting ||
      this.controlsSnapshot.stoppingDraft !== next.stoppingDraft ||
      this.controlsSnapshot.draftError !== next.draftError ||
      this.controlsSnapshot.draftNotice !== next.draftNotice ||
      this.controlsSnapshot.pendingGeneratedDraft !== next.pendingGeneratedDraft ||
      this.controlsSnapshot.sending !== next.sending ||
      this.controlsSnapshot.sendError !== next.sendError
    ) {
      this.controlsSnapshot = {
        context: next.context,
        hasText,
        hasDraftContent,
        saveState: next.saveState,
        drafting: next.drafting,
        stoppingDraft: next.stoppingDraft,
        draftError: next.draftError,
        draftNotice: next.draftNotice,
        pendingGeneratedDraft: next.pendingGeneratedDraft,
        sending: next.sending,
        sendError: next.sendError
      }
    }
    for (const listener of this.listeners) listener()
  }
}
