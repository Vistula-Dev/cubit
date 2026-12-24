import { useState } from 'react'
import { useProviderStatuses } from '../modelTargets/useProviderStatuses'
import { ProviderCards } from './ProviderSettings'
import { SettingsContent } from './SettingsContent'
import { UpdatesContent } from './UpdatesContent'

export default function SettingsDialogContent({
  onClose,
  initialTab
}: {
  onClose: () => void
  initialTab: 'general' | 'diagnostics'
}): React.JSX.Element {
  const [search, setSearch] = useState('')
  const { statuses, error, send } = useProviderStatuses()
  return (
    <SettingsContent
      initialTab={initialTab}
      onClose={onClose}
      search={search}
      onSearch={setSearch}
      statuses={statuses}
      providers={<ProviderCards statuses={statuses} error={error} search={search} send={send} />}
      updates={<UpdatesContent statuses={statuses} send={send} />}
    />
  )
}
