import type { JsonValue } from '../../../../shared/drafts.ts'
import type {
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
  /** Fields that left the draft here, although the main process has not confirmed it yet. */
  private readonly taking = new Set<string>()
  private current: LiveDraft
  private loadState: 'loading' | 'loaded' | 'failed' = 'loading'
  private failure: string | null = null
  private sending: Promise<void> | undefined
  private saving: Promise<string | null> | undefined

  constructor(document: LiveDraftDocument, send: LiveDraftsAPI['request']) {
    this.document = document
    this.send = send
    this.current = { document, revision: 0, fields: {} }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The unsaved value of a field, or undefined when the field has none. */
  read(field: string): JsonValue | undefined {
    if (this.taking.has(field)) return undefined
    const local = this.local.get(field)
    return local ? local.edit?.value : this.current.fields[field]?.value
  }

  /** The saved value the unsaved one started from. */
  base(field: string): JsonValue | undefined {
    const local = this.local.get(field)
    return local ? local.edit?.base : this.current.fields[field]?.base
  }

  /** The fields that have an unsaved value. */
  fields(): string[] {
    const fields = new Set([...Object.keys(this.current.fields), ...this.local.keys()])
    return [...fields].filter((field) => this.read(field) !== undefined)
  }

  /** Whether the draft was read from the main process. Until then, its fields may be missing. */
  getLoadState = (): 'loading' | 'loaded' | 'failed' => this.loadState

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

  async load(): Promise<void> {
    const reply = await this.request({ action: 'read', document: this.document })
    if (reply.draft) this.adopt(reply.draft)
    else this.loadState = 'failed'
    this.notify()
  }

  /** Applies a draft from the main process. Text still being typed here stays on top of it. */
  receive(draft: LiveDraft): void {
    if (this.adopt(draft)) this.notify()
  }

  /** Keeps the newer of two drafts, and tells whether that changed anything. */
  private adopt(draft: LiveDraft): boolean {
    const loaded = this.loadState === 'loaded'
    this.loadState = 'loaded'
    if (draft.revision <= this.current.revision) return !loaded
    this.current = draft
    return true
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

  /**
   * Removes the fields from every view, and resolves with the ones that this call removed. A field
   * that another window takes at the same time goes to only one of them.
   */
  async take(fields: string[]): Promise<string[]> {
    const wanted = fields.filter((field) => this.read(field) !== undefined)
    if (!wanted.length) return []
    wanted.forEach((field) => this.taking.add(field))
    this.notify()
    await this.flush()
    const reply = await this.request({ action: 'take', document: this.document, fields: wanted })
    for (const field of wanted) {
      this.taking.delete(field)
      if (reply.draft) this.local.delete(field)
    }
    if (reply.draft) this.adopt(reply.draft)
    this.failure = reply.ok ? null : reply.error
    this.notify()
    return reply.taken ?? []
  }

  async discard(): Promise<void> {
    this.timer.cancel()
    this.local.clear()
    this.refused.clear()
    this.current = { ...this.current, fields: {} }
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
      this.adopt(draft)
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
