import { Stack, Text } from '@mantine/core'
import { replyError } from '../../../../shared/actionReply'
import { DownloadSimpleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { FieldAction } from '../FieldHeader'

export function DiagnosticExport({ workItemId }: { workItemId: string }): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.diagnostics.request({ action: 'export', workItemId })
      setError(replyError(reply))
    } catch {
      setError('The diagnostic report could not be exported.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Stack gap="xs" align="flex-start">
      <FieldAction
        label="Export Work Item debug report"
        disabled={busy}
        onClick={() => void save()}
      >
        <DownloadSimpleIcon size={18} aria-hidden />
      </FieldAction>
      {error && (
        <Text role="alert" size="sm">
          {error}
        </Text>
      )}
    </Stack>
  )
}
