import { IconButton } from '../IconButton'
import { ArrowCircleUpIcon } from '@phosphor-icons/react'
import { useAppUpdate } from './useAppUpdate'

/** Appears in the sidebar once an update has downloaded, like T3 Code's restart pill. */
export function AppUpdateButton(): React.JSX.Element | null {
  const { state, request } = useAppUpdate()
  if (state?.status !== 'downloaded') return null
  const label = `Restart to update Cubit to v${state.version}`
  return (
    <IconButton
      label={label}
      icon={<ArrowCircleUpIcon aria-hidden size={20} />}
      size="lg"
      onClick={() => void request('install')}
    />
  )
}
