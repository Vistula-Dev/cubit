import type { JsonValue } from '../../../../shared/drafts.ts'
import type {
  HistoryDirection,
  LiveDraft,
  LiveDraftDocument,
  LiveDraftField,
  LiveDraftReply,
  LiveDraftsAPI
} from '../../../../shared/liveDrafts.ts'
import { SettleTimer } from './SettleTimer.ts'

/** Text the main process has not confirmed yet. */
interface LocalEdit {
  /** Null when the field is back at its saved value. */
  edit: LiveDraftField | null
  /** The document revision this editing started from. */
  revision: number
}

const unavailable: LiveDraftReply = {
  ok: false,
  error: 'The draft could not be kept for a restart. Keep this window open and retry.'
}

/** One window's copy of a document's live draft. All views of the document in the window use it. */
export class SharedDraft {
  private readonly document: LiveDraftDocument
  private readonly send: LiveDraftsAPI['request']
  private readonly timer = new SettleTimer(() => void this.flush())
  private readonly listeners = new Set<() => void>()
  private readonly local = new Map<string, LocalEdit>()
  private readonly refused = new Map<string, string>()
  private current: LiveDraft
  private failure: string | null = null
  private sending: Promise<void> | undefined
  private saving: Promise<string | null> | undefined

  constructor(document: LiveDraftDocument, send: LiveDraftsAPI['request']) {
    this.document = document
    this.send = send
    this.current = { document, revision: 0, fields: {}, history: { undo: [], redo: [] } }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The unsaved value of a field, or undefined when the field has none. */
  read(field: string): JsonValue | undefined {
    const local = this.local.get(field)
    return local ? local.edit?.value : this.current.fields[field]?.value
  }

  /** The saved value the unsaved one started from. */
  base(field: string): JsonValue | undefined {
    const local = this.local.get(field)
    return local ? local.edit?.base : this.current.fields[field]?.base
  }

  error = (): string | null => this.failure

  /** Fields whose text was refused because another window changed them first. */
  refusedFields(): string[] {
    return [...this.refused.keys()]
  }

  refusedValue(field: string): string | undefined {
    return this.refused.get(field)
  }

  dismissRefused(field: string): void {
    if (this.refused.delete(field)) this.notify()
  }

  /** Whether any view made an edit of these fields that Undo or Redo can change. */
  canStep(direction: HistoryDirection, fields: string[]): boolean {
    // Typing that is still here becomes the newest step, and leaves nothing to redo.
    const typed = [...this.local.keys()]
    if (direction === 'redo' && typed.length) return false
    const steps = this.current.history[direction]
    return fields.some((field) => steps.includes(field) || typed.includes(field))
  }

  /**
   * Undoes or redoes the newest edit of any view. `saved` reads the saved values of the fields that
   * can be edited now.
   */
  async step(direction: HistoryDirection, saved: () => Record<string, JsonValue>): Promise<void> {
    // The older text is compared with what a running save stores.
    await this.saving?.catch(() => null)
    await this.flush()
    // Typing that could not be sent is shown above the draft and would hide the change.
    if (this.local.size) return
    const reply = await this.request({
      action: 'history',
      document: this.document,
      direction,
      saved: saved()
    })
    if (reply.draft) this.receive(reply.draft)
    this.setFailure(reply)
  }

  async load(): Promise<void> {
    const reply = await this.request({ action: 'read', document: this.document })
    if (reply.draft) this.receive(reply.draft)
  }

  /** Applies a draft from the main process. Text still being typed here stays on top of it. */
  receive(draft: LiveDraft): void {
    if (draft.revision <= this.current.revision) return
    this.current = draft
    this.notify()
  }

  /** Shows the value at once and sends it after typing settles. */
  setValue(field: string, value: JsonValue, saved: JsonValue): void {
    if (Object.is(this.read(field) ?? saved, value)) return
    // The saved value is about to change during a save, so equal text can still be an edit.
    const edit =
      !this.saving && Object.is(value, saved) ? null : { value, base: this.base(field) ?? saved }
    const revision = this.local.get(field)?.revision ?? this.current.revision
    this.local.set(field, { edit, revision })
    this.notify()
    this.timer.schedule()
  }

  /** Resolves once the main process has every edit made here. */
  flush = (): Promise<void> => {
    this.timer.cancel()
    this.sending ??= this.sendEdits().finally(() => {
      this.sending = undefined
    })
    return this.sending
  }

  /** Runs one save at a time, so that a later save compares with what the earlier one stored. */
  save(run: () => Promise<string | null>): Promise<string | null> {
    const previous = this.saving ?? Promise.resolve(null)
    const saving = previous
      .catch(() => null)
      .then(run)
      .finally(() => {
        if (this.saving === saving) this.saving = undefined
      })
    this.saving = saving
    return saving
  }

  /** Clears the edits a save stored. Text typed since then stays unsaved. */
  async saved(values: Record<string, JsonValue>): Promise<void> {
    const reply = await this.request({ action: 'saved', document: this.document, values })
    if (reply.draft) this.receive(reply.draft)
    this.setFailure(reply)
  }

  async discard(): Promise<void> {
    this.timer.cancel()
    this.local.clear()
    this.refused.clear()
    this.current = { ...this.current, fields: {}, history: { undo: [], redo: [] } }
    this.notify()
    const reply = await this.request({ action: 'discard', document: this.document })
    if (reply.draft) this.receive(reply.draft)
    this.setFailure(reply)
  }

  private async sendEdits(): Promise<void> {
    for (;;) {
      const [next] = this.local
      if (!next) return
      const [field, sent] = next
      const { edit, revision } = sent
      const reply = await this.request({
        action: 'change',
        document: this.document,
        field,
        edit,
        revision
      })
      const { draft } = reply
      if (!draft) return this.setFailure(reply)
      const latest = this.local.get(field)
      if (!reply.ok && reply.conflict) {
        const text = latest?.edit?.value
        // Only text is worth keeping. A refused choice is made again with one click.
        if (typeof text === 'string' && text !== draft.fields[field]?.value)
          this.refused.set(field, text)
        this.local.delete(field)
      } else {
        if (latest === sent) this.local.delete(field)
        else if (latest) latest.revision = draft.revision
        this.failure = reply.ok ? null : reply.error
      }
      if (draft.revision > this.current.revision) this.current = draft
      this.notify()
    }
  }

  private async request(
    request: Parameters<LiveDraftsAPI['request']>[0]
  ): Promise<LiveDraftReply & { draft?: LiveDraft }> {
    try {
      return await this.send(request)
    } catch {
      return unavailable
    }
  }

  private setFailure(reply: LiveDraftReply): void {
    const failure = reply.ok ? null : reply.error
    if (failure === this.failure) return
    this.failure = failure
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }
}
