import { Button, Paper, Stack, Tabs, Text } from '@mantine/core'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { ExecutionProposalView } from '@renderer/components/ExecutionProposalView'
import { GateOneView } from '@renderer/components/GateOneView'
import { ImplementationPlanView } from '@renderer/components/ImplementationPlanView'
import { getLatestExecutionProposal } from '@renderer/models/agentRuns'
import { getKanbanColumn } from '@renderer/models/kanban'
import type { WorkItem } from '@renderer/models/WorkItem'
import { useTabValue } from '../components/tabContext'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import type { ConversationModelTarget } from '../../../shared/conversations'
import { getCurrentImplementationPlanVersions } from '../../../shared/workItemTimeline'

interface AutomationViewProps {
  agentRuns: AgentRunSnapshot[]
  hasRepository: boolean
  onCancelAgentRun: (runId: string) => void
  onDecideImplementationPlan: (
    workItem: WorkItem,
    decision: 'accept' | 'reject',
    comment?: string
  ) => Promise<string | null>
  onGenerateExecutionProposal: (
    workItem: WorkItem,
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  onGenerateImplementationPlan: (
    workItem: WorkItem,
    target: ConversationModelTarget
  ) => Promise<string | null>
  onOpenImplementation: (workItem: WorkItem) => Promise<string | null>
  onResetWorkItem: (workItem: WorkItem) => Promise<void>
  workItems: WorkItem[]
}

interface AutomationPagesProps {
  agentRuns: AgentRunSnapshot[]
  hasRepository: boolean
  onCancelAgentRun: (runId: string) => void
  onDecideImplementationPlan: (
    decision: 'accept' | 'reject',
    comment?: string
  ) => Promise<string | null>
  onGenerateExecutionProposal: (
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  onGenerateImplementationPlan: (target: ConversationModelTarget) => Promise<string | null>
  onOpenImplementation: () => Promise<string | null>
  onReset: () => Promise<void>
  workItem: WorkItem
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

function AutomationPages({
  agentRuns,
  hasRepository,
  onCancelAgentRun,
  onDecideImplementationPlan,
  onGenerateExecutionProposal,
  onGenerateImplementationPlan,
  onOpenImplementation,
  onReset,
  workItem
}: AutomationPagesProps): React.JSX.Element {
  const hasExecutionProposal = Boolean(getLatestExecutionProposal(workItem))
  const hasImplementationPlan = Boolean(
    getCurrentImplementationPlanVersions(workItem.timeline).length
  )
  const [page, setPage] = useTabValue<'execution-proposal' | 'implementation-plan' | 'gate-one'>(
    `automation-page-${workItem.id}`,
    'execution-proposal'
  )
  const run = agentRuns.find(({ workItemId }) => workItemId === workItem.id)
  const anotherRunActive = agentRuns.some(
    ({ status, workItemId }) => status === 'running' && workItemId !== workItem.id
  )
  const visiblePage = !hasExecutionProposal
    ? 'execution-proposal'
    : page === 'gate-one' && !hasImplementationPlan
      ? 'implementation-plan'
      : page

  return (
    <Stack>
      <Tabs
        onChange={(value) =>
          setPage(
            value === 'gate-one'
              ? 'gate-one'
              : value === 'implementation-plan'
                ? 'implementation-plan'
                : 'execution-proposal'
          )
        }
        value={visiblePage}
      >
        <Tabs.List mb="md">
          <Tabs.Tab value="execution-proposal">Execution Proposal</Tabs.Tab>
          <Tabs.Tab disabled={!hasExecutionProposal} value="implementation-plan">
            Implementation Plan
          </Tabs.Tab>
          <Tabs.Tab disabled={!hasImplementationPlan} value="gate-one">
            Gate 1
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="execution-proposal">
          <ExecutionProposalView
            activeRun={run?.kind === 'execution_proposal' ? run : null}
            anotherRunActive={anotherRunActive}
            onCancel={onCancelAgentRun}
            onGenerate={onGenerateExecutionProposal}
            workItem={workItem}
          />
        </Tabs.Panel>
        <Tabs.Panel value="implementation-plan">
          <ImplementationPlanView
            activeRun={run?.kind === 'implementation_plan' ? run : null}
            anotherRunActive={anotherRunActive}
            hasRepository={hasRepository}
            onCancel={onCancelAgentRun}
            onGenerate={onGenerateImplementationPlan}
            workItem={workItem}
          />
        </Tabs.Panel>
        <Tabs.Panel value="gate-one">
          <GateOneView
            onDecide={onDecideImplementationPlan}
            onOpenImplementation={onOpenImplementation}
            workItem={workItem}
          />
        </Tabs.Panel>
      </Tabs>
      {workItem.lifecycleState !== 'draft' && (
        <DeleteConfirmationControl
          confirmLabel="Confirm Reset"
          confirmationText="Reset this Work Item to Draft? Timeline history will be kept, but existing workflow evidence will no longer be used."
          label="Reset to Draft"
          onDelete={() => void onReset()}
        />
      )}
    </Stack>
  )
}

export function AutomationView({
  agentRuns,
  hasRepository,
  onCancelAgentRun,
  onDecideImplementationPlan,
  onGenerateExecutionProposal,
  onGenerateImplementationPlan,
  onOpenImplementation,
  onResetWorkItem,
  workItems
}: AutomationViewProps): React.JSX.Element {
  const assistedWorkItems = workItems.filter(({ assistanceMode }) => assistanceMode)
  const [selectedWorkItemId, setSelectedWorkItemId] = useTabValue<string | null>(
    'automation-work-item',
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

  return (
    <Stack aria-label="Automation" component="section">
      <div className="grid gap-4 md:grid-cols-[minmax(14rem,0.3fr)_1fr]">
        <WorkItemPicker
          onSelect={setSelectedWorkItemId}
          selectedWorkItemId={selectedWorkItem.id}
          workItems={assistedWorkItems}
        />
        <AutomationPages
          agentRuns={agentRuns}
          hasRepository={hasRepository}
          onCancelAgentRun={onCancelAgentRun}
          onDecideImplementationPlan={(decision, comment) =>
            onDecideImplementationPlan(selectedWorkItem, decision, comment)
          }
          onGenerateExecutionProposal={(provider, model) =>
            onGenerateExecutionProposal(selectedWorkItem, provider, model)
          }
          onGenerateImplementationPlan={(target) =>
            onGenerateImplementationPlan(selectedWorkItem, target)
          }
          onOpenImplementation={() => onOpenImplementation(selectedWorkItem)}
          onReset={() => onResetWorkItem(selectedWorkItem)}
          workItem={selectedWorkItem}
        />
      </div>
    </Stack>
  )
}
