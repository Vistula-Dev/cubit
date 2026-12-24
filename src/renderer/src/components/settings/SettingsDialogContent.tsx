import { useState } from 'react'
import { useProviderStatuses } from '../modelTargets/useProviderStatuses'
import { ProviderCards } from './ProviderSettings'
import { SettingsContent } from './SettingsContent'
import { UpdatesContent } from './UpdatesContent'
import { useProviderDrafts } from './useProviderDrafts'

export default function SettingsDialogContent({
  onClose,
  initialTab
}: {
  onClose: () => void
  initialTab: 'general' | 'diagnostics'
}): React.JSX.Element {
  const [search, setSearch] = useState('')
  const { statuses, error, send } = useProviderStatuses()
  const drafts = useProviderDrafts(statuses)
  return (
    <SettingsContent
      initialTab={initialTab}
      onClose={onClose}
      search={search}
      onSearch={setSearch}
      statuses={statuses}
      providers={
        <ProviderCards
          statuses={statuses}
          drafts={drafts}
          error={error}
          search={search}
          send={send}
        />
      }
      updates={<UpdatesContent statuses={statuses} send={send} />}
    />
  )
}
