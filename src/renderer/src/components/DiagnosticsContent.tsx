import { Group, Stack, Text } from '@mantine/core'
import { DownloadSimpleIcon, TrashIcon } from '@phosphor-icons/react'
import type { DiagnosticSummary } from '../../../shared/diagnostics'
import { useDiagnostics, type DiagnosticControls } from '../utils/useDiagnostics'
import { FieldAction } from './FieldHeader'

function DiagnosticActions({
  report,
  controls
}: {
  report: DiagnosticSummary
  controls: DiagnosticControls
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      <FieldAction
        label="Save diagnostic report"
        disabled={controls.busy}
        onClick={() => void controls.request({ action: 'save', id: report.id })}
      >
        <DownloadSimpleIcon size={18} aria-hidden />
      </FieldAction>
      <FieldAction
        label="Delete diagnostic report"
        disabled={controls.busy}
        onClick={() => void controls.request({ action: 'delete', id: report.id })}
      >
        <TrashIcon size={18} aria-hidden />
      </FieldAction>
    </Group>
  )
}

function DiagnosticRow({
  report,
  controls
}: {
  report: DiagnosticSummary
  controls: DiagnosticControls
}): React.JSX.Element {
  return (
    <Group
      justify="space-between"
      wrap="nowrap"
      align="flex-start"
      className="border-b border-foreground-secondary/20 pb-3"
    >
      <Stack gap={4} className="min-w-0">
        <Text size="sm" fw={600}>
          {report.trigger.replaceAll('-', ' ')} · {report.occurrences} occurrence
          {report.occurrences === 1 ? '' : 's'}
        </Text>
        <Text size="xs" className="!text-foreground-secondary">
          {new Date(report.lastSeenAt).toLocaleString()}
        </Text>
        <Text size="sm" lineClamp={3} className="break-words whitespace-pre-wrap">
          {report.error}
        </Text>
      </Stack>
      <DiagnosticActions report={report} controls={controls} />
    </Group>
  )
}

export default function DiagnosticsContent(): React.JSX.Element {
  const controls = useDiagnostics()
  return (
    <Stack component="section" aria-label="Diagnostics" gap="md">
      <Text size="sm">
        Reports stay on this device until you save and share them. The latest 10 reports are
        retained; repeated errors are grouped within each app session.
      </Text>
      <Text size="sm" className="!text-foreground-secondary">
        Credentials, email addresses, and local user paths are redacted on a best-effort basis.
        Review reports before sharing. Attachment contents are excluded.
      </Text>
      {controls.reply.error && <Text role="alert">{controls.reply.error}</Text>}
      {!controls.reply.reports.length && <Text size="sm">No diagnostic reports saved.</Text>}
      {controls.reply.reports.map((report) => (
        <DiagnosticRow key={report.id} report={report} controls={controls} />
      ))}
    </Stack>
  )
}
