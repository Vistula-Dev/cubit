import { hasText } from '../../../utils/hasText.ts'
import type { TabControls } from '../../workbench/tabContext.tsx'
import type { AttachmentQueue, QueuedAttachment } from './AttachmentQueue.ts'
import type { SharedMessage } from './SharedMessage.ts'
import type { TakenMessage, UnsentMessage } from './UnsentMessage.ts'

type DraftTab = Pick<TabControls, 'getDraft' | 'queueDraft' | 'setDraft' | 'subscribeValues'>

/** The text of a message that has no Conversation yet, which belongs to one view. */
export class TabMessage implements UnsentMessage {
  private readonly tab: DraftTab | null
  private readonly listeners = new Set<() => void>()
  private html = ''
  private queued: (() => string) | null = null
  private successor: SharedMessage | null = null

  constructor(tab: DraftTab | null) {
    this.tab = tab
    this.html = tab?.getDraft() ?? ''
  }

  getHtml = (): string => this.html

  queueHtml = (read: () => string): void => {
    this.queued = read
    this.tab?.queueDraft(() => {
      this.readQueued()
      return this.html
    })
  }

  settle = (): void => {
    if (!this.queued) return
    this.readQueued()
    this.tab?.setDraft(this.html)
  }

  clear = (): void => this.set('')

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** No other view can send it. */
  isSending = (): boolean => false

  take = async (files: QueuedAttachment[], queue: AttachmentQueue): Promise<TakenMessage> => {
    this.settle()
    const { html } = this
    this.set('')
    const { items, complete } = await queue.take(files)
    return { html, files: items, complete }
  }

  finish = async (returned: TakenMessage | null, queue: AttachmentQueue): Promise<void> => {
    if (!returned) return
    queue.restore(returned.files)
    if (!hasText(returned.html)) return
    if (this.successor) return this.successor.putBack(returned.html)
    this.settle()
    this.set(returned.html + this.html)
  }

  /**
   * Hands over the text once its Conversation exists, and what a failed send returns later. Null
   * ends this.
   */
  moveTo(target: SharedMessage | null): (() => void) | undefined {
    this.successor = target
    if (!target) return undefined
    const move = (): void => {
      const html = this.tab ? this.tab.getDraft() : this.html
      if (!html) return
      this.set('')
      if (hasText(html)) target.adopt(html)
    }
    this.settle()
    move()
    // A send that began before this view was drawn anew can still return its text to the tab.
    return this.tab?.subscribeValues(move)
  }

  private readQueued(): void {
    if (this.queued) this.html = this.queued()
    this.queued = null
  }

  private set(html: string): void {
    this.queued = null
    this.html = html
    this.tab?.setDraft(html)
    for (const listener of this.listeners) listener()
  }
}
