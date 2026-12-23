import { Stack, Text } from '@mantine/core'
import { DownloadSimpleIcon } from '@phosphor-icons/react'
import { useTrackedRequest } from '../../utils/useTrackedRequest'
import { FieldAction } from '../FieldHeader'

export function DiagnosticExport({ workItemId }: { workItemId: string }): React.JSX.Element {
  const { busy, error, track } = useTrackedRequest()
  return (
    <Stack gap="xs" align="flex-start">
      <FieldAction
        label="Export Work Item debug report"
        disabled={busy}
        onClick={() =>
          void track(() => window.api.diagnostics.request({ action: 'export', workItemId }))
        }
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
