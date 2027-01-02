import {
  attachmentIdOf,
  interruptedAttachment,
  isAttachmentBeingRead
} from '../../shared/draftAttachments.ts'
import type { DraftSummary, JsonValue } from '../../shared/drafts.ts'
import {
  liveDraftContentSchema,
  liveDraftKey,
  type LiveDraft,
  type LiveDraftDocument,
  type LiveDraftField,
  type LiveDraftReply,
  type LiveDraftRequest
} from '../../shared/liveDrafts.ts'
import { sameValue } from '../../shared/sameValue.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import type { DraftStore } from './DraftStore.ts'

interface OpenDraft {
  document: LiveDraftDocument
  title: string
  revision: number
  fields: Record<string, LiveDraftField>
  /** The revision that last changed the text of each field, including fields without a draft now. */
  changed: Map<string, number>
  /** The last value a save stored for each field, and the revision in which it did. */
  settled: Map<string, { revision: number; value: JsonValue }>
  /** The window that added each field, which alone can read the file of an attachment. */
  owners: Map<string, number>
  storedAt: string | null
  written: Promise<void>
}

function snapshot({ document, revision, fields }: OpenDraft): LiveDraft {
  return { document, revision, fields: { ...fields } }
}

/** How a draft names the record it belongs to. */
const ownerFields: Record<
  LiveDraftDocument['kind'],
  (id: string) => Pick<DraftSummary, 'workItemId' | 'conversationId'>
> = {
  workItem: (id) => ({ workItemId: id }),
  message: (id) => ({ conversationId: id })
}

interface ReadingWindow {
  windowId: number
  finished: () => void
}

/** Marks the files that no window can finish reading, and returns their fields. */
function interruptAttachments(
  fields: Record<string, LiveDraftField>,
  lost: (field: string) => boolean
): string[] {
  return Object.entries(fields).flatMap(([field, content]) => {
    const value = attachmentIdOf(field) && lost(field) && interruptedAttachment(content.value)
    if (!value) return []
    fields[field] = { ...content, value }
    return [field]
  })
}

/**
 * The saved value a draft started from. It stays the same while the draft lives. Text typed while
 * another view saved the field continues from what that save stored.
 */
function baseOf(
  draft: OpenDraft,
  field: string,
  edit: LiveDraftField,
  revision: number
): JsonValue {
  const settled = draft.settled.get(field)
  if (settled && settled.revision > revision) return settled.value
  return (draft.fields[field] ?? edit).base
}

/** Holds the one draft of each document that every view in every window edits. */
export class LiveDrafts {
  private readonly store: DraftStore
  private readonly titleOf: (document: LiveDraftDocument) => Promise<string | null>
  private readonly publish: (draft: LiveDraft) => void
  // Requests await the same promise, so they run in the order in which they arrived.
  private readonly drafts = new Map<string, Promise<OpenDraft>>()
  /** The same drafts once they are open, for answers that cannot wait. */
  private readonly opened = new Map<string, OpenDraft>()
  private readonly reading = new Set<ReadingWindow>()

  /** `titleOf` names the saved record, or returns null when it does not exist. */
  constructor(
    store: DraftStore,
    titleOf: (document: LiveDraftDocument) => Promise<string | null>,
    publish: (draft: LiveDraft) => void
  ) {
    this.store = store
    this.titleOf = titleOf
    this.publish = publish
  }

  /** `windowId` names the window that asks, until it is released. */
  async request(request: LiveDraftRequest, windowId: number): Promise<LiveDraftReply> {
    let draft: OpenDraft
    try {
      draft = await this.open(request.document)
    } catch (error) {
      return { ok: false, error: userMessage(error, 'The draft could not be opened.') }
    }
    if (request.action === 'read') return { ok: true, draft: snapshot(draft) }
    let taken: string[] | undefined
    if (request.action === 'change') {
      if ((draft.changed.get(request.field) ?? 0) > request.revision)
        return {
          ok: false,
          conflict: true,
          error: 'This field was changed in another window.',
          draft: snapshot(draft)
        }
      draft.revision++
      draft.changed.set(request.field, draft.revision)
      if (request.edit && !draft.fields[request.field]) draft.owners.set(request.field, windowId)
      if (request.edit)
        draft.fields[request.field] = {
          value: request.edit.value,
          base: baseOf(draft, request.field, request.edit, request.revision)
        }
      else delete draft.fields[request.field]
    } else if (request.action === 'take') {
      taken = [...new Set(request.fields)].filter((field) => draft.fields[field])
      if (!taken.length) return { ok: true, draft: snapshot(draft), taken }
      this.clear(draft, taken)
    } else if (request.action === 'saved') {
      draft.revision++
      this.settle(draft, request.values)
    } else this.clear(draft, Object.keys(draft.fields))
    // Later requests may change the draft during the write, so the reply is fixed first.
    const result = this.announce(draft)
    try {
      await this.write(draft)
      return { ok: true, draft: result, taken }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(
          error,
          'The draft could not be kept for a restart. Check file permissions and available disk space.'
        ),
        draft: result,
        taken
      }
    }
  }

  /** Resolves once the window has read its files. Undefined when it is not reading any. */
  finishReading(windowId: number): Promise<void> | undefined {
    if (!this.isReading(windowId)) return undefined
    return new Promise((finished) => this.reading.add({ windowId, finished }))
  }

  /** Marks the files that a window was still reading when it closed, reloaded or crashed. */
  async release(windowId: number): Promise<void> {
    await Promise.allSettled(
      [...this.drafts.values()].map(async (opened) => {
        const draft = await opened
        const fields = interruptAttachments(
          draft.fields,
          (field) => draft.owners.get(field) === windowId
        )
        if (!fields.length) return
        draft.revision++
        for (const field of fields) draft.changed.set(field, draft.revision)
        this.announce(draft)
        await this.write(draft)
      })
    )
  }

  /** Deletes the draft of a record that no longer exists. */
  async remove(document: LiveDraftDocument): Promise<void> {
    const key = liveDraftKey(document)
    const opened = this.drafts.get(key)
    this.drafts.delete(key)
    this.opened.delete(key)
    this.settleReading()
    await opened?.then(({ written }) => written).catch(() => undefined)
    await this.store.remove(key)
  }

  async flush(): Promise<void> {
    await Promise.allSettled([...this.drafts.values()].map(async (draft) => (await draft).written))
    await this.store.flush()
  }

  private announce(draft: OpenDraft): LiveDraft {
    const result = snapshot(draft)
    this.publish(result)
    this.settleReading()
    return result
  }

  private isReading(windowId: number): boolean {
    return [...this.opened.values()].some(({ fields, owners }) =>
      Object.entries(fields).some(
        ([field, { value }]) => owners.get(field) === windowId && isAttachmentBeingRead(value)
      )
    )
  }

  private settleReading(): void {
    for (const waiting of this.reading) {
      if (this.isReading(waiting.windowId)) continue
      this.reading.delete(waiting)
      waiting.finished()
    }
  }

  private clear(draft: OpenDraft, fields: string[]): void {
    draft.revision++
    for (const field of fields) {
      draft.changed.set(field, draft.revision)
      draft.owners.delete(field)
      delete draft.fields[field]
    }
  }

  /** Clears the fields whose text was saved. Text that is newer than the save stays. */
  private settle(draft: OpenDraft, values: Record<string, JsonValue>): void {
    for (const [field, value] of Object.entries(values)) {
      draft.settled.set(field, { revision: draft.revision, value })
      const current = draft.fields[field]
      if (!current) continue
      if (sameValue(current.value, value)) delete draft.fields[field]
      else draft.fields[field] = { ...current, base: value }
    }
  }

  private open(document: LiveDraftDocument): Promise<OpenDraft> {
    const key = liveDraftKey(document)
    let opened = this.drafts.get(key)
    if (!opened) {
      opened = this.load(document)
      this.drafts.set(key, opened)
      opened.then(
        (draft) => {
          if (this.drafts.get(key) === opened) this.opened.set(key, draft)
        },
        () => {
          if (this.drafts.get(key) === opened) this.drafts.delete(key)
        }
      )
    }
    return opened
  }

  private async load(document: LiveDraftDocument): Promise<OpenDraft> {
    const title = await this.titleOf(document)
    if (title === null) throw new UserFacingError('The record of this draft no longer exists.')
    const stored = await this.store.read(liveDraftKey(document))
    const content = liveDraftContentSchema.safeParse(stored?.value).data
    const { revision, fields } = content ?? { revision: 0, fields: {} }
    // The windows of the earlier run are gone.
    interruptAttachments(fields, () => true)
    return {
      document,
      title,
      revision,
      fields,
      changed: new Map(Object.keys(fields).map((field) => [field, revision])),
      settled: new Map(),
      owners: new Map(),
      storedAt: stored?.updatedAt ?? null,
      written: Promise.resolve()
    }
  }

  private write(draft: OpenDraft): Promise<void> {
    const writing = draft.written.then(() => this.persist(draft))
    draft.written = writing.catch(() => undefined)
    return writing
  }

  private async persist(draft: OpenDraft): Promise<void> {
    const { document, title, revision, fields, storedAt } = draft
    const key = liveDraftKey(document)
    if (!Object.keys(fields).length) {
      await this.store.remove(key)
      draft.storedAt = null
      return
    }
    const attachmentIds = Object.keys(fields).flatMap((field) => attachmentIdOf(field) ?? [])
    const result = await this.store.save(
      {
        key,
        kind: document.kind,
        title,
        ...ownerFields[document.kind](document.id),
        ...(attachmentIds.length && { attachmentIds }),
        value: { revision, fields: { ...fields } },
        baseRevision: null,
        updatedAt: new Date().toISOString()
      },
      { expectedUpdatedAt: storedAt }
    )
    if (!result.ok) throw new UserFacingError('The stored draft was changed outside this editor.')
    draft.storedAt = result.draft.updatedAt
  }
}
