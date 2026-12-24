import { useState } from 'react'
import type { ProviderConfig, ProviderId, ProviderStatus } from '../../../../shared/providers'

interface ProviderDraft {
  /** The saved configuration the draft started from. */
  saved: string
  config: ProviderConfig
}

export interface ProviderDrafts {
  get: (status: ProviderStatus) => ProviderConfig
  set: (status: ProviderStatus, config: ProviderConfig) => void
}

/** Unsaved provider edits, kept while their panel is unmounted and dropped once the saved configuration changes. */
export function useProviderDrafts(statuses: ProviderStatus[]): ProviderDrafts {
  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, ProviderDraft>>>({})
  const stale = statuses.filter(({ id, config }) => {
    const draft = drafts[id]
    return draft && draft.saved !== JSON.stringify(config)
  })
  if (stale.length)
    setDrafts({ ...drafts, ...Object.fromEntries(stale.map(({ id }) => [id, undefined])) })
  return {
    get: ({ id, config }) => drafts[id]?.config ?? config,
    set: ({ id, config: saved }, config) =>
      setDrafts((current) => ({ ...current, [id]: { saved: JSON.stringify(saved), config } }))
  }
}
