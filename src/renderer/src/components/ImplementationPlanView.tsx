import { Paper, Select, Stack, Text, Title } from '@mantine/core'
import { useTabValue } from './tabContext'
import { AssistantMarkdown } from './AssistantMarkdown'
import { ImplementationPlanControl } from './ImplementationPlanControl'
import { getCurrentImplementationPlanFailure } from '@renderer/models/agentRuns'
import type { WorkItem } from '@renderer/models/WorkItem'
import type { ConversationModelTarget } from '../../../shared/conversations'
import type { ImplementationPlanRunSnapshot } from '../../../shared/agentRuns'
import {
  getCurrentImplementationPlanCorrection,
  getCurrentImplementationPlanVersions,
  getLatestImplementationPlanTarget
} from '../../../shared/workItemTimeline'

interface ImplementationPlanViewProps {
  activeRun: ImplementationPlanRunSnapshot | null
  anotherRunActive: boolean
  hasRepository: boolean
  onCancel: (runId: string) => void
  onGenerate: (target: ConversationModelTarget) => Promise<string | null>
  workItem: WorkItem
}

export function ImplementationPlanView({
  activeRun,
  anotherRunActive,
  hasRepository,
  onCancel,
  onGenerate,
  workItem
}: ImplementationPlanViewProps): React.JSX.Element {
  const versions = getCurrentImplementationPlanVersions(workItem.timeline)
  const latest = versions.at(-1)
  const [selectedId, setSelectedId] = useTabValue<string | null>(
    `plan-version-${workItem.id}`,
    latest?.id ?? null
  )
  const selected = versions.find(({ id }) => id === selectedId) ?? latest
  const failure = getCurrentImplementationPlanFailure(workItem)
  const preferredTarget = getLatestImplementationPlanTarget(workItem.timeline)
  const canGenerate =
    activeRun?.status === 'running' ||
    workItem.lifecycleState === 'execution_proposal' ||
    workItem.lifecycleState === 'implementation_plan_failed' ||
    (workItem.lifecycleState === 'preparing_implementation_plan' &&
      Boolean(getCurrentImplementationPlanCorrection(workItem.timeline)))

  return (
    <Paper className="bg-background-secondary" p="md" withBorder>
      <Stack>
        <Title order={2}>Implementation plan</Title>
        {activeRun?.status === 'running' && <Text>Generating implementation plan…</Text>}
        {failure && (
          <Text className="text-danger" role="alert">
            {failure}
          </Text>
        )}
        {versions.length > 1 && (
          <Select
            data={versions.map((version, index) => ({
              value: version.id,
              label: `Version ${index + 1} · ${new Date(version.timestamp).toLocaleString()}`
            }))}
            label="Plan version"
            onChange={setSelectedId}
            value={selected?.id ?? null}
          />
        )}
        {selected ? (
          <AssistantMarkdown content={selected.payload} />
        ) : (
          !failure && <Text c="dimmed">No implementation plan has been generated yet.</Text>
        )}
        {canGenerate && (
          <ImplementationPlanControl
            activeRun={activeRun}
            anotherRunActive={anotherRunActive}
            hasRepository={hasRepository}
            onCancel={onCancel}
            onGenerate={onGenerate}
            preferredTarget={preferredTarget}
          />
        )}
      </Stack>
    </Paper>
  )
}
