import type { BrowserWindow, WebContents } from 'electron'
import { z } from 'zod'
import type { TrustedIpc } from '../TrustedIpc.ts'
import {
  summarizeConversation,
  type ConversationEvent,
  type ConversationStreamEvent
} from '../../shared/conversations.ts'

const subscription = z.object({ conversationId: z.uuid(), subscribe: z.boolean() }).strict()

export class ConversationSubscriptions {
  private readonly subscriptions = new WeakMap<WebContents, Map<string, number>>()
  private readonly ipc: Pick<TrustedIpc, 'broadcast'>

  constructor(ipc: Pick<TrustedIpc, 'handle' | 'broadcast'>) {
    this.ipc = ipc
    ipc.handle('conversations:subscription', (input, window) => {
      const { conversationId, subscribe } = subscription.parse(input)
      this.update(window.webContents, conversationId, subscribe)
    })
  }

  private update(contents: WebContents, id: string, subscribe: boolean): void {
    let counts = this.subscriptions.get(contents)
    if (!counts) {
      if (!subscribe) return
      counts = new Map()
      this.subscriptions.set(contents, counts)
      contents.on('did-start-navigation', (details) => {
        if (details.isMainFrame && !details.isSameDocument)
          this.subscriptions.get(contents)?.clear()
      })
      contents.on('render-process-gone', () => this.subscriptions.get(contents)?.clear())
    }
    const count = (counts.get(id) ?? 0) + (subscribe ? 1 : -1)
    if (count > 0) counts.set(id, count)
    else counts.delete(id)
  }

  private interested(id: string): (window: BrowserWindow) => boolean {
    return (window) => this.subscriptions.get(window.webContents)?.has(id) ?? false
  }

  emit(event: ConversationEvent): void {
    this.ipc.broadcast('conversations:summary', summarizeConversation(event.conversation))
    this.ipc.broadcast('conversations:event', event, this.interested(event.conversation.id))
  }

  stream(event: ConversationStreamEvent): void {
    this.ipc.broadcast('conversations:stream', event, this.interested(event.conversationId))
  }
}
