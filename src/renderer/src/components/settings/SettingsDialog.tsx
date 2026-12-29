import { GearIcon } from '@phosphor-icons/react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { usePlaceRequest } from '../navigation/placeContext'
import { IconButton } from '../IconButton'
import { useWorkbenchCommands } from '../workbench/useWorkbenchCommands'

const SettingsDialogContent = lazy(() => import('./SettingsDialogContent'))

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
  const requested = usePlaceRequest(({ kind }) => kind === 'setting')
  if (requested && !opened) setOpened(true)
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
        <Suspense fallback={<div role="status">Loading settings...</div>}>
          <SettingsDialogContent initialTab={dialog.section} onClose={dialog.close} />
        </Suspense>
      )}
    </>
  )
}
