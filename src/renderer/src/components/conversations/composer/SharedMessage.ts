import { attachmentField } from '../../../../../shared/draftAttachments.ts'
import { hasText } from '../../../utils/hasText.ts'
import type { SharedDraft } from '../../workbench/SharedDraft.ts'
import type { AttachmentQueue, QueuedAttachment } from './AttachmentQueue.ts'
import type { TakenMessage, UnsentMessage } from './UnsentMessage.ts'

export const messageTextField = 'text'

/** The text in the shared message draft of a Conversation, which all its views show. */
export class SharedMessage implements UnsentMessage {
  readonly subscribe: UnsentMessage['subscribe']
  readonly settle: UnsentMessage['settle']
  readonly isSending: UnsentMessage['isSending']
  private readonly draft: SharedDraft

  constructor(draft: SharedDraft) {
    this.draft = draft
    this.subscribe = draft.subscribe
    this.isSending = draft.isSending
    this.settle = () => draft.readQueued()
  }

  getHtml = (): string => {
    const text = this.draft.read(messageTextField)
    return typeof text === 'string' ? text : ''
  }

  queueHtml = (read: () => string): void => this.draft.queueValue(messageTextField, read, '')

  clear = (): void => this.draft.setValue(messageTextField, '', '')

  take = async (files: QueuedAttachment[]): Promise<TakenMessage | null> => {
    const taken = await this.draft.takeToSend([
      messageTextField,
      ...files.map(({ id }) => attachmentField(id))
    ])
    if (!Object.keys(taken).length) return null
    const html = taken[messageTextField]
    const won = files.filter(({ id }) => attachmentField(id) in taken)
    return {
      html: typeof html === 'string' ? html : '',
      files: won,
      complete: won.length === files.length
    }
  }

  finish = async (returned: TakenMessage | null, queue: AttachmentQueue): Promise<void> => {
    try {
      if (!returned) return
      queue.restore(returned.files)
      // Until its files are back, no view may send the text without them.
      await queue.settled()
      if (hasText(returned.html)) await this.putBack(returned.html)
    } finally {
      await this.draft.endSending()
    }
  }

  putBack(html: string): Promise<void> {
    return this.draft.putBack(messageTextField, html)
  }

  /** Receives the text of a new Conversation that exists now. */
  adopt(html: string): void {
    // The view that wrote it keeps showing it without waiting for the main process.
    if (this.draft.read(messageTextField) === undefined)
      this.draft.setValue(messageTextField, html, '')
    else void this.putBack(html)
  }
}
