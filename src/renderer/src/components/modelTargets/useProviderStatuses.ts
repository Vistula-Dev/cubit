import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useCallback, useSyncExternalStore, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import type {
  ConversationModelTarget,
  ProviderReply,
  ProviderRequest,
  ProviderStatus
} from '../../../../shared/providers'

import { snapshotStore } from '../../utils/snapshotStore'
import { providerRequests } from './providerRequests'

const store = snapshotStore<ProviderReply>(
  { ok: true, statuses: [], defaultTarget: null },
  (listener) => window.api.providers.onChanged(listener),
  () => window.api.providers.request({ action: 'state' }),
  ({ statuses, defaultTarget }) => ({
    ok: false,
    error: unavailableMessage,
    statuses,
    defaultTarget
  })
)
const command = providerRequests((input) => window.api.providers.request(input))
const disabled = (): (() => void) => () => {}
export interface ProviderStatuses {
  statuses: ProviderStatus[]
  error: string | null
  /** Sends a command and keeps its error local to the caller. */
  send: (request: ProviderRequest) => Promise<void>
  /** Forgets the error of the last command. */
  clearError: () => void
}

export function useProviderStatuses(enabled = true): ProviderStatuses {
  const reply = useSyncExternalStore(enabled ? store.subscribe : disabled, store.getSnapshot)
  const [error, setError] = useState<string | null>(null)
  const send = useCallback(async (input: ProviderRequest): Promise<void> => {
    try {
      setError(replyError(await command(input)))
    } catch {
      setError(unavailableMessage)
    }
  }, [])
  const clearError = useCallback(() => setError(null), [])
  return { statuses: reply.statuses, error: error ?? replyError(reply), send, clearError }
}

/** The Model Target that a new Conversation uses unless the user chooses another one. */
export function useDefaultModelTarget(): ConversationModelTarget | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot).defaultTarget
}
