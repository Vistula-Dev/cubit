import type { JsonValue } from '../../../../shared/drafts.ts'
import type {
  LiveDraft,
  LiveDraftDocument,
  LiveDraftField,
  LiveDraftReply,
  LiveDraftsAPI
} from '../../../../shared/liveDrafts.ts'
import { sameValue } from '../../../../shared/sameValue.ts'
import { SettleTimer } from './SettleTimer.ts'

/** Text the main process has not confirmed yet. */
interface LocalEdit {
  /** Null when the field is back at its saved value. */
  edit: LiveDraftField | null
  /** The document revision this editing started from. */
  revision: number
}

/** Text that is read only once typing settles, because reading it is slow. */
interface QueuedText {
  read: () => string
  saved: JsonValue
}

/** Joins two texts, or keeps the later value of a field without text. */
function joinText(
  first: JsonValue | undefined,
  second: JsonValue | undefined
): JsonValue | undefined {
  return typeof first === 'string' && typeof second === 'string'
    ? first + second
    : (second ?? first)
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
  private readonly queued = new Map<string, QueuedText>()
  /**
   * Fields that left the draft here, although the main process has not confirmed it yet, with what
   * was typed since.
   */
  private readonly taking = new Map<string, LocalEdit | null>()
  private current: LiveDraft
  private loadState: 'loading' | 'loaded' | 'failed' = 'loading'
  private failure: string | null = null
  private flushing: Promise<void> | undefined
  private saving: Promise<string | null> | undefined

  constructor(document: LiveDraftDocument, send: LiveDraftsAPI['request']) {
    this.document = document
    this.send = send
    this.current = { document, revision: 0, fields: {}, sending: false, returned: {} }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The unsaved value of a field, or undefined when the field has none. */
  read(field: string): JsonValue | undefined {
    const taking = this.taking.get(field)
    if (taking !== undefined) return taking?.edit?.value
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
    const fields = new Set([
      ...Object.keys(this.current.fields),
      ...this.local.keys(),
      ...this.taking.keys()
    ])
    return [...fields].filter((field) => this.read(field) !== undefined)
  }

  /** Whether the draft was read from the main process. Until then, its fields may be missing. */
  getLoadState = (): 'loading' | 'loaded' | 'failed' => this.loadState

  error = (): string | null => this.failure

  /** Whether any window is sending the message that it took from this draft. */
  isSending = (): boolean => this.current.sending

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
    // Typing so far does not know the newer draft.
    this.readQueued()
    this.current = { ...draft, fields: this.keepValues(draft.fields) }
    this.followReturned()
    return true
  }

  /** Keeps the identity of unchanged values, so that only readers of a changed field redraw. */
  private keepValues(fields: LiveDraft['fields']): LiveDraft['fields'] {
    return Object.fromEntries(
      Object.entries(fields).map(([field, next]) => {
        const previous = this.current.fields[field]
        const same = previous && sameValue(previous.value, next.value)
        return [field, same ? { ...next, value: previous.value } : next]
      })
    )
  }

  /** Adds text that was put back to the edits that did not know it, which are otherwise refused. */
  private followReturned(): void {
    for (const [field, { text, revision, previousRevision }] of Object.entries(
      this.current.returned
    )) {
      const local = this.local.get(field)
      if (!local || local.revision < previousRevision || local.revision >= revision) continue
      const { value, base } = local.edit ?? { value: '', base: '' }
      if (typeof value === 'string')
        this.local.set(field, { edit: { value: text + value, base }, revision })
    }
  }

  /** Shows the value at once and sends it after typing settles. */
  setValue(field: string, value: JsonValue, saved: JsonValue): void {
    if (Object.is(this.read(field) ?? saved, value)) return
    // The saved value is about to change during a save, so equal text can still be an edit.
    const edit =
      !this.saving && Object.is(value, saved) ? null : { value, base: this.base(field) ?? saved }
    const edits = this.taking.has(field) ? this.taking : this.local
    edits.set(field, { edit, revision: edits.get(field)?.revision ?? this.current.revision })
    this.notify()
    this.timer.schedule()
  }

  /** Like `setValue`, but reads the text after typing settles or when something needs it. */
  queueValue(field: string, read: () => string, saved: JsonValue): void {
    const queued = this.queued.get(field)
    if (queued && queued.read !== read) this.readQueued()
    this.queued.set(field, { read, saved })
    this.timer.schedule()
  }

  /** Reads the text that is still being typed, for example before its editor closes. */
  readQueued(): void {
    const queued = [...this.queued]
    this.queued.clear()
    for (const [field, { read, saved }] of queued) this.setValue(field, read(), saved)
  }

  /** Resolves once the main process has every edit made here. */
  flush = (): Promise<void> => {
    this.readQueued()
    this.timer.cancel()
    this.flushing ??= this.sendEdits().finally(() => {
      this.flushing = undefined
    })
    return this.flushing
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
   * Removes the fields from every view, and resolves with the values that this call removed. A
   * field that another window takes at the same time goes to only one of them.
   */
  async take(fields: string[]): Promise<Record<string, JsonValue>> {
    const wanted = this.beginTaking(fields)
    if (!wanted.length) return {}
    await this.flush()
    return this.finishTaking('take', wanted)
  }

  /**
   * Takes a message like `take`, and marks it as being sent in every view until `endSending`. Takes
   * nothing if a message is already being sent, or if another window just changed this one.
   */
  async takeToSend(fields: string[]): Promise<Record<string, JsonValue>> {
    const wanted = this.beginTaking(fields)
    if (!wanted.length) return {}
    const refused = wanted.map((field) => this.refused.get(field))
    await this.flush()
    const unchanged = wanted.every(
      (field, index) => !this.local.has(field) && this.refused.get(field) === refused[index]
    )
    if (unchanged) return this.finishTaking('takeToSend', wanted)
    this.readQueued()
    for (const field of wanted) this.keepTypedSince(field)
    this.notify()
    return {}
  }

  async endSending(): Promise<void> {
    const reply = await this.request({ action: 'endSending', document: this.document })
    if (reply.draft) this.receive(reply.draft)
  }

  /** Puts text that was taken back into every view, before anything typed since. */
  async putBack(field: string, text: string): Promise<void> {
    const reply = await this.request({ action: 'putBack', document: this.document, field, text })
    if (reply.draft) this.receive(reply.draft)
    else {
      this.readQueued()
      this.setValue(field, joinText(text, this.read(field)) ?? text, '')
    }
    this.setFailure(reply)
  }

  async discard(): Promise<void> {
    this.timer.cancel()
    this.queued.clear()
    this.local.clear()
    this.refused.clear()
    this.current = { ...this.current, fields: {} }
    this.notify()
    const reply = await this.request({ action: 'discard', document: this.document })
    if (reply.draft) this.receive(reply.draft)
    this.setFailure(reply)
  }

  private beginTaking(fields: string[]): string[] {
    this.readQueued()
    const wanted = fields.filter(
      (field) => !this.taking.has(field) && this.read(field) !== undefined
    )
    if (!wanted.length) return []
    wanted.forEach((field) => this.taking.set(field, null))
    this.notify()
    return wanted
  }

  private async finishTaking(
    action: 'take' | 'takeToSend',
    fields: string[]
  ): Promise<Record<string, JsonValue>> {
    const reply = await this.request({ action, document: this.document, fields })
    const { draft } = reply
    this.readQueued()
    if (draft) {
      for (const field of fields) this.local.delete(field)
      this.adopt(draft)
    }
    for (const field of fields) this.keepTypedSince(field, draft?.revision)
    this.followReturned()
    this.failure = reply.ok ? null : reply.error
    this.notify()
    return reply.taken ?? {}
  }

  /** Shows the field again, and turns what was typed during the take into an edit of its own. */
  private keepTypedSince(field: string, takenAt?: number): void {
    const typed = this.taking.get(field)
    this.taking.delete(field)
    if (!typed?.edit) return
    if (takenAt !== undefined) this.local.set(field, { edit: typed.edit, revision: takenAt })
    else this.setValue(field, joinText(this.read(field), typed.edit.value)!, typed.edit.base)
    this.timer.schedule()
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
      // Typing since the request is not in the draft yet, and the reply may show another text.
      this.readQueued()
      const { draft } = reply
      if (!draft) return this.setFailure(reply)
      this.adopt(draft)
      const latest = this.local.get(field)
      // An edit that took in the returned text knows the newer draft, so it is sent again.
      if (latest && latest.revision > revision) continue
      if (!reply.ok && reply.conflict) {
        const text = latest?.edit?.value
        // Only text is worth keeping. A refused choice is made again with one click.
        if (typeof text === 'string' && text !== draft.fields[field]?.value)
          this.refused.set(field, text)
        this.local.delete(field)
      } else {
        if (latest === sent) this.local.delete(field)
        else if (latest) latest.revision = draft.revision
        this.followReturned()
        this.failure = reply.ok ? null : reply.error
      }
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
