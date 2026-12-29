import { Menu } from '@mantine/core'
import { CheckIcon } from '@phosphor-icons/react'
import type { WorkbenchWindowSummary } from '../../../shared/workbenchWindows'
import { useWindowList } from './useWindowList'

function WindowMenuItem({
  entry,
  current,
  itemClass,
  onSelect
}: {
  entry: WorkbenchWindowSummary
  current: boolean
  itemClass: string
  onSelect: (entry: WorkbenchWindowSummary) => void
}): React.JSX.Element {
  return (
    <Menu.Item
      aria-current={current ? 'true' : undefined}
      className={itemClass}
      leftSection={current ? <CheckIcon aria-hidden size={14} /> : <span className="w-3.5" />}
      onClick={() => onSelect(entry)}
    >
      <span className="block max-w-72 truncate">{entry.name}</span>
    </Menu.Item>
  )
}

export function WindowMenu({
  itemClass,
  onError
}: {
  itemClass: string
  onError: (error: string | null) => void
}): React.JSX.Element {
  const { windows, currentWindowId } = useWindowList()
  const focusWindow = (entry: WorkbenchWindowSummary): void => {
    onError(null)
    void window.api.workspace
      .focus(entry.id)
      .then((reply) => {
        if (!reply.ok) onError(reply.error)
      })
      .catch(() => onError('Could not focus the window.'))
  }
  if (!windows.length) {
    return (
      <Menu.Item className={itemClass} disabled>
        No open windows
      </Menu.Item>
    )
  }
  return (
    <>
      {windows.map((entry) => (
        <WindowMenuItem
          key={entry.id}
          entry={entry}
          current={entry.id === currentWindowId}
          itemClass={itemClass}
          onSelect={focusWindow}
        />
      ))}
    </>
  )
}
