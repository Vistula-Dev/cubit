import { Button, Modal, Stack, Text } from '@mantine/core'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { ExecutionProposalControl } from '@renderer/components/ExecutionProposalControl'
import { WorkItemFormFields } from '@renderer/components/WorkItemFormFields'
import { WorkItemTimeline } from '@renderer/components/WorkItemTimeline'
import { WorkItemWorkspaceControl } from '@renderer/components/WorkItemWorkspaceControl'
import { getLatestExecutionProposal } from '@renderer/models/agentRuns'
import { WorkItem } from '@renderer/models/WorkItem'
import { useState, type SubmitEvent } from 'react'
import type { ExecutionProposalRunSnapshot } from '../../../shared/agentRuns'

interface EditWorkItemModalProps {
  activeRun: ExecutionProposalRunSnapshot | null
  anotherRunActive: boolean
  onCancelAgentRun: (runId: string) => void
  onClose: () => void
  onDelete: () => void
  onEdit: (name: string, description: string, assistanceMode: boolean) => Promise<void>
  onGenerateExecutionProposal: (
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  onWorkspaceCreated: () => Promise<void>
  opened: boolean
  workItem: WorkItem
}

export function EditWorkItemModal({
  activeRun,
  anotherRunActive,
  onCancelAgentRun,
  onClose,
  onDelete,
  onEdit,
  onGenerateExecutionProposal,
  onWorkspaceCreated,
  opened,
  workItem
}: EditWorkItemModalProps): React.JSX.Element {
  const [assistanceMode, setAssistanceMode] = useState(workItem.assistanceMode)
  const [description, setDescription] = useState(workItem.description)
  const [name, setName] = useState(workItem.name)
  const [nameError, setNameError] = useState<string>()
  const hasExecutionProposal = Boolean(getLatestExecutionProposal(workItem))

  const save = (): Promise<void> =>
    onEdit(name.trim() || workItem.name, description, assistanceMode)

  const close = (): void => {
    void save().then(onClose)
  }

  const updateWorkItem = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Work item name is required')
      return
    }
    await save()
    onClose()
  }

  return (
    <Modal
      centered
      onClose={close}
      opened={opened}
      removeScrollProps={{ removeScrollBar: false }}
      title="Edit Work Item"
    >
      <form onSubmit={updateWorkItem}>
        <Stack>
          <WorkItemFormFields
            assistanceMode={assistanceMode}
            assistanceModeDisabled={workItem.lifecycleState !== 'draft'}
            description={description}
            name={name}
            nameError={nameError}
            onAssistanceModeChange={setAssistanceMode}
            onDescriptionChange={setDescription}
            onNameChange={(nextName) => {
              setName(nextName)
              setNameError(undefined)
            }}
          />
          <Text c="dimmed" size="sm">
            Lifecycle state: {workItem.lifecycleState}
          </Text>
          {assistanceMode && !hasExecutionProposal && (
            <ExecutionProposalControl
              activeRun={activeRun}
              anotherRunActive={anotherRunActive}
              hasWorkspace={Boolean(workItem.workspace)}
              onCancel={onCancelAgentRun}
              onGenerate={async (provider, model) => {
                const trimmedName = name.trim()
                if (!trimmedName) {
                  setNameError('Work item name is required')
                  return Promise.resolve('Enter a Work Item name before generating a proposal.')
                }
                await onEdit(trimmedName, description, assistanceMode)
                return onGenerateExecutionProposal(provider, model)
              }}
            />
          )}
          <WorkItemTimeline entries={workItem.timeline} />
          <WorkItemWorkspaceControl onCreated={onWorkspaceCreated} workItem={workItem} />
          <Button type="submit">Update Work Item</Button>
          <DeleteConfirmationControl
            confirmationText="Delete this work item permanently? This will also discard all associated automation runs."
            label="Delete Work Item"
            onDelete={onDelete}
          />
        </Stack>
      </form>
    </Modal>
  )
}
