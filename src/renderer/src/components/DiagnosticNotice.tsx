import { Text } from '@mantine/core'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useEffect } from 'react'
import { useDiagnostics } from '../utils/useDiagnostics'
import { FieldAction } from './FieldHeader'
import { GlobalNotice } from './GlobalNoticeStack'

export function DiagnosticContext({ workItemId }: { workItemId?: string }): null {
  useEffect(() => {
    const send = (): void => {
      if (workItemId && document.hasFocus())
        void window.api.diagnostics
          .request({ action: 'context', workItemId })
          .catch(() => undefined)
    }
    send()
    window.addEventListener('focus', send)
    return () => window.removeEventListener('focus', send)
  }, [workItemId])
  return null
}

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

export default function DiagnosticNotice(): React.JSX.Element | null {
  const { reply, busy, request } = useDiagnostics()
  if (!reply.noticeCount && !reply.error) return null
  return (
    <GlobalNotice
      variant={reply.error && !reply.noticeCount ? 'error' : 'info'}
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
      <DiagnosticNoticeText count={reply.noticeCount} error={reply.error} />
    </GlobalNotice>
  )
}
