import { Button, Modal, Stack, Text } from '@mantine/core'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { ExecutionProposalControl } from '@renderer/components/ExecutionProposalControl'
import { WorkItemFormFields } from '@renderer/components/WorkItemFormFields'
import { WorkItemTimeline } from '@renderer/components/WorkItemTimeline'
import { getLatestExecutionProposal } from '@renderer/models/agentRuns'
import { WorkItem } from '@renderer/models/WorkItem'
import { useState, type SubmitEvent } from 'react'
import type { ExecutionProposalRunSnapshot } from '../../../shared/agentRuns'

interface EditWorkItemModalProps {
  activeRun: ExecutionProposalRunSnapshot | null
  anotherRunActive: boolean
  hasRepository: boolean
  onCancelAgentRun: (runId: string) => void
  onClose: () => void
  onDelete: () => void
  onEdit: (name: string, description: string, assistanceMode: boolean) => void
  onGenerateExecutionProposal: (
    name: string,
    description: string,
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  opened: boolean
  workItem: WorkItem
}

export function EditWorkItemModal({
  activeRun,
  anotherRunActive,
  hasRepository,
  onCancelAgentRun,
  onClose,
  onDelete,
  onEdit,
  onGenerateExecutionProposal,
  opened,
  workItem
}: EditWorkItemModalProps): React.JSX.Element {
  const [assistanceMode, setAssistanceMode] = useState(workItem.assistanceMode)
  const [description, setDescription] = useState(workItem.description)
  const [name, setName] = useState(workItem.name)
  const [nameError, setNameError] = useState<string>()
  const hasExecutionProposal = Boolean(getLatestExecutionProposal(workItem))

  const save = (): void => onEdit(name.trim() || workItem.name, description, assistanceMode)

  const close = (): void => {
    save()
    onClose()
  }

  const updateWorkItem = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Work item name is required')
      return
    }
    save()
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
              hasRepository={hasRepository}
              onCancel={onCancelAgentRun}
              onGenerate={(provider, model) => {
                const trimmedName = name.trim()
                if (!trimmedName) {
                  setNameError('Work item name is required')
                  return Promise.resolve('Enter a Work Item name before generating a proposal.')
                }
                onEdit(trimmedName, description, assistanceMode)
                return onGenerateExecutionProposal(trimmedName, description, provider, model)
              }}
            />
          )}
          <WorkItemTimeline entries={workItem.timeline} />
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
