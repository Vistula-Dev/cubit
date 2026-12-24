import { GearIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { IconButton } from '../IconButton'
import { useProviderStatuses } from '../modelTargets/useProviderStatuses'
import { useWorkbenchCommands } from '../workbench/useWorkbenchCommands'
import { ProviderCards } from './ProviderSettings'
import { SettingsContent } from './SettingsContent'
import { UpdatesContent } from './UpdatesContent'
import { useProviderDrafts } from './useProviderDrafts'

function SettingsDialogContent({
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

interface SettingsDialogState {
  opened: boolean
  section: 'general' | 'diagnostics'
  open: () => void
  close: () => void
}

function useSettingsDialog(): SettingsDialogState {
  const [opened, setOpened] = useState(false)
  const [section, setSection] = useState<'general' | 'diagnostics'>('general')
  const open = (): void => setOpened(true)
  useWorkbenchCommands([
    { id: 'file.settings', run: open },
    { id: 'view.appearance', run: open }
  ])
  useEffect(() => {
    const open = (): void => setOpened(true)
    window.addEventListener('open-provider-settings', open)
    const diagnostics = (): void => {
      setSection('diagnostics')
      setOpened(true)
    }
    window.addEventListener('open-diagnostics-settings', diagnostics)
    return () => {
      window.removeEventListener('open-provider-settings', open)
      window.removeEventListener('open-diagnostics-settings', diagnostics)
    }
  }, [])
  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key === ','
      ) {
        event.preventDefault()
        open()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return {
    opened,
    section,
    open,
    close: () => {
      setOpened(false)
      setSection('general')
    }
  }
}

/** The Settings button with the dialog that it, the menus and other views open. */
export function SettingsDialog(): React.JSX.Element {
  const dialog = useSettingsDialog()
  return (
    <>
      <IconButton
        label="Settings"
        icon={<GearIcon aria-hidden size={20} />}
        size="lg"
        aria-pressed={dialog.opened}
        onClick={dialog.open}
      />
      {dialog.opened && (
        <SettingsDialogContent initialTab={dialog.section} onClose={dialog.close} />
      )}
    </>
  )
}
