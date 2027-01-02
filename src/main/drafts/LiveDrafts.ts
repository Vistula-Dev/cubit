import type { JsonValue } from '../../shared/drafts.ts'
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
import { DraftHistory } from './DraftHistory.ts'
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
  /** Lasts until Cubit closes. Only the draft itself survives a restart. */
  history: DraftHistory
  /** Fields that Undo or Redo returned to the saved value, which a running save can still replace. */
  returned: Map<string, JsonValue>
  storedAt: string | null
  written: Promise<void>
}

function snapshot({ document, revision, fields, history }: OpenDraft): LiveDraft {
  return {
    document,
    revision,
    fields: { ...fields },
    history: { undo: history.fields('undo'), redo: history.fields('redo') }
  }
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

/** Records what an edit of the user changes. Must run before the edit is applied. */
function recordEdit(
  { fields, history }: OpenDraft,
  field: string,
  after: JsonValue,
  base: JsonValue
): void {
  history.record({ field, before: fields[field]?.value ?? base, after }, Date.now())
}

/** Undoes or redoes one edit. The result is unsaved text like any other edit. */
function stepHistory(
  draft: OpenDraft,
  { direction, saved }: Extract<LiveDraftRequest, { action: 'history' }>
): void {
  const { fields, history } = draft
  const current = Object.fromEntries(
    Object.entries(saved).map(([field, value]) => [field, fields[field]?.value ?? value])
  )
  const change = history.take(direction, current)
  if (!change) return
  const { field, value } = change
  const base = fields[field]?.base ?? saved[field]
  draft.changed.set(field, draft.revision)
  if (sameValue(value, base)) {
    delete fields[field]
    draft.returned.set(field, value)
  } else {
    fields[field] = { value, base }
    draft.returned.delete(field)
  }
}

/** Holds the one draft of each document that every view in every window edits. */
export class LiveDrafts {
  private readonly store: DraftStore
  private readonly titleOf: (document: LiveDraftDocument) => Promise<string | null>
  private readonly publish: (draft: LiveDraft) => void
  // Requests await the same promise, so they run in the order in which they arrived.
  private readonly drafts = new Map<string, Promise<OpenDraft>>()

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

  async request(request: LiveDraftRequest): Promise<LiveDraftReply> {
    let draft: OpenDraft
    try {
      draft = await this.open(request.document)
    } catch (error) {
      return { ok: false, error: userMessage(error, 'The draft could not be opened.') }
    }
    if (request.action === 'read') return { ok: true, draft: snapshot(draft) }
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
      draft.returned.delete(request.field)
      if (request.edit) {
        const base = baseOf(draft, request.field, request.edit, request.revision)
        recordEdit(draft, request.field, request.edit.value, base)
        draft.fields[request.field] = { value: request.edit.value, base }
      } else {
        const base = draft.fields[request.field]?.base
        if (base !== undefined) recordEdit(draft, request.field, base, base)
        delete draft.fields[request.field]
      }
    } else {
      draft.revision++
      if (request.action === 'saved') this.settle(draft, request.values)
      else if (request.action === 'history') stepHistory(draft, request)
      else {
        for (const field of Object.keys(draft.fields)) draft.changed.set(field, draft.revision)
        draft.fields = {}
        draft.history.clear()
        draft.returned.clear()
      }
    }
    // Later requests may change the draft during the write, so the reply is fixed first.
    const result = snapshot(draft)
    this.publish(result)
    try {
      await this.write(draft)
      return { ok: true, draft: result }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(
          error,
          'The draft could not be kept for a restart. Check file permissions and available disk space.'
        ),
        draft: result
      }
    }
  }

  /** Deletes the draft of a record that no longer exists. */
  async remove(document: LiveDraftDocument): Promise<void> {
    const key = liveDraftKey(document)
    const opened = this.drafts.get(key)
    this.drafts.delete(key)
    await opened?.then(({ written }) => written).catch(() => undefined)
    await this.store.remove(key)
  }

  async flush(): Promise<void> {
    await Promise.allSettled([...this.drafts.values()].map(async (draft) => (await draft).written))
    await this.store.flush()
  }

  /** Clears the fields whose text was saved. Text that is newer than the save stays. */
  private settle(draft: OpenDraft, values: Record<string, JsonValue>): void {
    draft.history.endStep()
    for (const [field, value] of Object.entries(values)) {
      draft.settled.set(field, { revision: draft.revision, value })
      const returned = draft.returned.get(field)
      draft.returned.delete(field)
      if (returned !== undefined) draft.fields[field] = { value: returned, base: value }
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
      opened.catch(() => {
        if (this.drafts.get(key) === opened) this.drafts.delete(key)
      })
    }
    return opened
  }

  private async load(document: LiveDraftDocument): Promise<OpenDraft> {
    const title = await this.titleOf(document)
    if (title === null) throw new UserFacingError('The record of this draft no longer exists.')
    const stored = await this.store.read(liveDraftKey(document))
    const content = liveDraftContentSchema.safeParse(stored?.value).data
    const { revision, fields } = content ?? { revision: 0, fields: {} }
    return {
      document,
      title,
      revision,
      fields,
      changed: new Map(Object.keys(fields).map((field) => [field, revision])),
      settled: new Map(),
      history: new DraftHistory(),
      returned: new Map(),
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
    const result = await this.store.save(
      {
        key,
        kind: document.kind,
        title,
        workItemId: document.id,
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
