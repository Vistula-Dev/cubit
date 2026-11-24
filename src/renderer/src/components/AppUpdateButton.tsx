import { ActionIcon, Tooltip } from '@mantine/core'
import { ArrowCircleUpIcon } from '@phosphor-icons/react'
import { useAppUpdate } from '../utils/useAppUpdate'

/** Appears in the sidebar once an update has downloaded, like T3 Code's restart pill. */
export default function AppUpdateButton(): React.JSX.Element | null {
  const { state, request } = useAppUpdate()
  if (state?.status !== 'downloaded') return null
  const label = `Restart to update Cubit to v${state.version}`
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        className="sidebar-button"
        onClick={() => void request('install')}
        size="lg"
        variant="subtle"
      >
        <ArrowCircleUpIcon aria-hidden size={20} />
      </ActionIcon>
    </Tooltip>
  )
}
