import { Text } from '@mantine/core'
import { GlobalNotice, NoticeAction } from '../GlobalNoticeStack'
import type { UndoTimer } from './UndoTimer'

interface UndoNoticeProps {
  message: string
  error: string | null
  undoing: boolean
  timer: UndoTimer
  onUndo: () => void
  onDismiss: () => void
}

export function UndoNotice({
  message,
  error,
  undoing,
  timer,
  onUndo,
  onDismiss
}: UndoNoticeProps): React.JSX.Element {
  return (
    <GlobalNotice
      variant={error ? 'error' : 'info'}
      role="status"
      onPointerEnter={() => timer.pause('pointer')}
      onPointerLeave={() => timer.resume('pointer')}
      onFocus={() => timer.pause('focus')}
      onBlur={(event) => {
        // Leaving the window blurs the button too, but it keeps the focus.
        if (document.activeElement !== event.target) timer.resume('focus')
      }}
      onDismiss={onDismiss}
      dismissDisabled={undoing}
      actions={
        <NoticeAction disabled={undoing} onClick={onUndo}>
          Undo
        </NoticeAction>
      }
    >
      <Text size="sm">{message}</Text>
      {error && <Text size="sm">{error}</Text>}
    </GlobalNotice>
  )
}
