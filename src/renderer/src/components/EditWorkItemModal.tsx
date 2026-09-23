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
  onEdit: (name: string, description: string, assistanceMode: boolean) => Promise<string | null>
  onGenerateExecutionProposal: (
    provider: 'ollama' | 'lmstudio',
    model: string
  ) => Promise<string | null>
  onOpenConversation: (conversationId: string) => void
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
  onOpenConversation,
  onWorkspaceCreated,
  opened,
  workItem
}: EditWorkItemModalProps): React.JSX.Element {
  const [assistanceMode, setAssistanceMode] = useState(workItem.assistanceMode)
  const [description, setDescription] = useState(workItem.description)
  const [name, setName] = useState(workItem.name)
  const [nameError, setNameError] = useState<string>()
  const [conversationError, setConversationError] = useState<string>()
  const hasExecutionProposal = Boolean(getLatestExecutionProposal(workItem))

  const save = (): Promise<string | null> =>
    onEdit(name.trim() || workItem.name, description, assistanceMode)

  const close = (): void => {
    void save().then((error) => {
      if (error) setConversationError(error)
      else onClose()
    })
  }

  const updateWorkItem = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Work item name is required')
      return
    }
    const error = await save()
    if (error) {
      setConversationError(error)
      return
    }
    onClose()
  }

  const openConversation = async (): Promise<void> => {
    if (!name.trim()) {
      setNameError('Work item name is required')
      return
    }
    setConversationError(undefined)
    const error = await save()
    if (error) {
      setConversationError(error)
      return
    }
    try {
      const reply = await window.api.conversations.request({
        action: 'bindWorkItem',
        workItemId: workItem.id
      })
      if (reply.ok && reply.conversation) onOpenConversation(reply.conversation.id)
      else setConversationError(reply.ok ? 'Conversation could not be opened.' : reply.error)
    } catch {
      setConversationError('Conversation controls are unavailable.')
    }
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
                const error = await onEdit(trimmedName, description, assistanceMode)
                if (error) return error
                return onGenerateExecutionProposal(provider, model)
              }}
            />
          )}
          <WorkItemTimeline entries={workItem.timeline} />
          <WorkItemWorkspaceControl onCreated={onWorkspaceCreated} workItem={workItem} />
          {assistanceMode && (
            <Button
              className="!bg-background-secondary !text-foreground"
              onClick={() => void openConversation()}
              type="button"
            >
              Plan and implement in Conversation
            </Button>
          )}
          {conversationError && <Text role="alert">{conversationError}</Text>}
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
