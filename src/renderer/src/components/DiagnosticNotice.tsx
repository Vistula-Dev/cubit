import { Group, Text } from '@mantine/core'
import { ArrowSquareOutIcon, XIcon } from '@phosphor-icons/react'
import { useEffect } from 'react'
import { useDiagnostics } from '../utils/useDiagnostics'
import { FieldAction } from './FieldHeader'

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
  error?: string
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
    <Group
      role="status"
      className="fixed right-4 bottom-4 z-50 max-w-md rounded-sm border border-foreground-secondary/30 bg-background-secondary p-3 text-foreground"
      wrap="nowrap"
    >
      <DiagnosticNoticeText count={reply.noticeCount} error={reply.error} />
      <FieldAction
        label="Open Diagnostics"
        onClick={() => {
          window.dispatchEvent(new Event('open-diagnostics-settings'))
          void request({ action: 'acknowledge' })
        }}
      >
        <ArrowSquareOutIcon size={18} aria-hidden />
      </FieldAction>
      {reply.noticeCount > 0 && (
        <FieldAction
          label="Dismiss diagnostic notice"
          disabled={busy}
          onClick={() => void request({ action: 'acknowledge' })}
        >
          <XIcon size={18} aria-hidden />
        </FieldAction>
      )}
    </Group>
  )
}
