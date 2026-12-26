import { useEffect, useRef, useState } from 'react'
import {
  isConversationTurnActive,
  type ConversationStreamEvent,
  type ConversationTurn
} from '../../../shared/conversations'

interface StreamText {
  revision: number
  text: string
}

export function useStreamingText(
  conversationId: string,
  turn: ConversationTurn,
  snapshotRevision: number
): string {
  const [stream, setStream] = useState<StreamText>({
    revision: snapshotRevision,
    text: turn.assistantText
  })
  const current = useRef(stream)
  const pending = useRef<ConversationStreamEvent[]>([])
  const resyncing = useRef(false)
  const frame = useRef<number | null>(null)
  const schedule = (): void => {
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      setStream(current.current)
    })
  }
  const active = isConversationTurnActive(turn)

  useEffect(() => {
    if (snapshotRevision < current.current.revision) return
    current.current = { revision: snapshotRevision, text: turn.assistantText }
    setStream(current.current)
  }, [snapshotRevision, turn.assistantText])

  useEffect(() => {
    if (!active) return
    let disposed = false
    const apply = (event: ConversationStreamEvent): boolean => {
      if (event.revision <= current.current.revision) return true
      if (event.revision !== current.current.revision + 1) return false
      current.current = {
        revision: event.revision,
        text: event.append ? current.current.text + event.text : event.text
      }
      schedule()
      return true
    }
    const drainPending = (): void => {
      pending.current.sort((left, right) => left.revision - right.revision)
      pending.current = pending.current.filter((event) => !apply(event))
    }
    const resync = (): void => {
      if (resyncing.current) return
      resyncing.current = true
      let recovered = false
      void window.api.conversations
        .request({ action: 'read', conversationId })
        .then((reply) => {
          if (disposed || !reply.ok || !reply.conversation) return
          const next = reply.conversation
          const nextTurn = next.turns.find(({ id }) => id === turn.id)
          if (!nextTurn) return
          recovered = true
          const revision = next.streamRevision ?? 0
          if (revision >= current.current.revision) {
            current.current = { revision, text: nextTurn.assistantText }
            schedule()
          }
          drainPending()
        })
        .finally(() => {
          resyncing.current = false
          if (!disposed && recovered && pending.current.length) resync()
        })
        .catch(() => {
          // A later stream event or snapshot can retry recovery.
        })
    }
    const unsubscribe = window.api.conversations.onStream((event) => {
      if (event.conversationId !== conversationId || event.turnId !== turn.id) return
      if (!apply(event)) {
        pending.current.push(event)
        resync()
      } else if (pending.current.length) {
        drainPending()
        if (pending.current.length) resync()
      }
    })
    resync()
    return () => {
      disposed = true
      pending.current = []
      resyncing.current = false
      unsubscribe()
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
        frame.current = null
        setStream(current.current)
      }
    }
  }, [active, conversationId, turn.id])

  return active && stream.revision >= snapshotRevision ? stream.text : turn.assistantText
}
