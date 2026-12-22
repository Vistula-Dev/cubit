import { Text } from '@mantine/core'
import { replyError } from '../../../../shared/actionReply'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useDiagnostics } from './useDiagnostics'
import { FieldAction } from '../FieldHeader'
import { GlobalNotice } from '../GlobalNoticeStack'

function DiagnosticNoticeText({
  count,
  error
}: {
  count: number
  error: string | null
}): React.JSX.Element {
  return (
    <div>
      {count > 0 && (
        <Text size="sm">
          {count} diagnostic report{count === 1 ? '' : 's'} from your previous session. Review in
          Settings → Diagnostics.
        </Text>
      )}
      {error && (
        <Text role="alert" size="sm">
          {error}
        </Text>
      )}
    </div>
  )
}

export function DiagnosticNotice(): React.JSX.Element | null {
  const { reply, busy, request } = useDiagnostics()
  if (!reply.noticeCount && reply.ok) return null
  return (
    <GlobalNotice
      variant={!reply.ok && !reply.noticeCount ? 'error' : 'info'}
      role="status"
      actions={
        <FieldAction
          label="Open Diagnostics"
          onClick={() => {
            window.dispatchEvent(new Event('open-diagnostics-settings'))
            void request({ action: 'acknowledge' })
          }}
        >
          <ArrowSquareOutIcon size={18} aria-hidden />
        </FieldAction>
      }
      onDismiss={reply.noticeCount > 0 ? () => void request({ action: 'acknowledge' }) : undefined}
      dismissLabel="Dismiss diagnostic notice"
      dismissDisabled={busy}
    >
      <DiagnosticNoticeText count={reply.noticeCount} error={replyError(reply)} />
    </GlobalNotice>
  )
}
