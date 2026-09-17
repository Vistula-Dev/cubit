import { Button, Paper, Stack, Text } from '@mantine/core'
import { ExecutionProposalView } from '@renderer/components/ExecutionProposalView'
import { getKanbanColumn } from '@renderer/models/kanban'
import type { WorkItem } from '@renderer/models/WorkItem'
import { useState } from 'react'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'

interface AutomationViewProps {
  agentRuns: AgentRunSnapshot[]
  hasRepository: boolean
  onCancelAgentRun: (runId: string) => void
  onGenerateExecutionProposal: (
    workItem: WorkItem,
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  workItems: WorkItem[]
}

interface WorkItemPickerProps {
  onSelect: (workItemId: string) => void
  selectedWorkItemId: string | null
  workItems: WorkItem[]
}

function formatLifecycle(value: string): string {
  return value.replaceAll('_', ' ')
}

function WorkItemPicker({
  onSelect,
  selectedWorkItemId,
  workItems
}: WorkItemPickerProps): React.JSX.Element {
  return (
    <Paper
      aria-label="Assisted Work Items"
      className="bg-background-secondary"
      component="nav"
      p="md"
      withBorder
    >
      <Stack gap="xs">
        {workItems.map((workItem) => {
          const selected = workItem.id === selectedWorkItemId
          const lifecycle = formatLifecycle(workItem.lifecycleState)
          const column = getKanbanColumn(workItem.lifecycleState)
          return (
            <Button
              aria-pressed={selected}
              fullWidth
              key={workItem.id}
              onClick={() => onSelect(workItem.id)}
              styles={{
                root: {
                  backgroundColor: selected
                    ? 'var(--color-foreground-secondary)'
                    : 'var(--color-background)',
                  color: selected ? 'var(--color-background)' : 'var(--color-foreground)'
                },
                label: { justifyContent: 'space-between', width: '100%' }
              }}
              variant="default"
            >
              <span className="min-w-0 flex-1 truncate text-left">{workItem.name}</span>
              <span
                aria-label={`Status: ${lifecycle}`}
                className="ml-3 size-3 shrink-0 rounded-full"
                role="img"
                style={{
                  backgroundColor:
                    selected && column.id === 'backlog'
                      ? column.color
                      : (column.badgeColor ?? column.color)
                }}
                title={`Status: ${lifecycle}`}
              />
            </Button>
          )
        })}
      </Stack>
    </Paper>
  )
}

export function AutomationView({
  agentRuns,
  hasRepository,
  onCancelAgentRun,
  onGenerateExecutionProposal,
  workItems
}: AutomationViewProps): React.JSX.Element {
  const assistedWorkItems = workItems.filter(({ assistanceMode }) => assistanceMode)
  const [selectedWorkItemId, setSelectedWorkItemId] = useState<string | null>(
    assistedWorkItems[0]?.id ?? null
  )
  const selectedWorkItem =
    assistedWorkItems.find(({ id }) => id === selectedWorkItemId) ?? assistedWorkItems[0] ?? null

  if (!selectedWorkItem)
    return (
      <Stack align="center" aria-label="Automation" component="section" py="xl">
        <Text c="dimmed">Enable assistance on a Work Item to inspect its automation workflow.</Text>
      </Stack>
    )

  const run = agentRuns.find(({ workItemId }) => workItemId === selectedWorkItem.id)
  const activeRun = run?.kind === 'execution_proposal' ? run : null
  const anotherRunActive = agentRuns.some(
    ({ status, workItemId }) => status === 'running' && workItemId !== selectedWorkItem.id
  )

  return (
    <Stack aria-label="Automation" component="section">
      <div className="grid gap-4 md:grid-cols-[minmax(14rem,0.3fr)_1fr]">
        <WorkItemPicker
          onSelect={setSelectedWorkItemId}
          selectedWorkItemId={selectedWorkItem.id}
          workItems={assistedWorkItems}
        />
        <ExecutionProposalView
          activeRun={activeRun}
          anotherRunActive={anotherRunActive}
          hasRepository={hasRepository}
          onCancel={onCancelAgentRun}
          onGenerate={(provider, model) =>
            onGenerateExecutionProposal(selectedWorkItem, provider, model)
          }
          workItem={selectedWorkItem}
        />
      </div>
    </Stack>
  )
}
