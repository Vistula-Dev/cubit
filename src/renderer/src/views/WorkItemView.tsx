import { Button, Stack, Text, Title } from '@mantine/core'
import { BackButton } from '@renderer/components/BackButton'
import { DeleteConfirmationControl } from '@renderer/components/DeleteConfirmationControl'
import { ExecutionProposalControl } from '@renderer/components/ExecutionProposalControl'
import { WorkItemFormFields } from '@renderer/components/WorkItemFormFields'
import { WorkItemTimeline } from '@renderer/components/WorkItemTimeline'
import { getLatestExecutionProposal } from '@renderer/models/agentRuns'
import { WorkItem } from '@renderer/models/WorkItem'
import { useTabGuard, useTabValue } from '../components/tabContext'
import { useState, type SubmitEvent } from 'react'
import type { ExecutionProposalRunSnapshot } from '../../../shared/agentRuns'

interface WorkItemViewProps {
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
  workItem: WorkItem
}

export default function WorkItemView({
  activeRun,
  anotherRunActive,
  onCancelAgentRun,
  onClose,
  onDelete,
  onEdit,
  onGenerateExecutionProposal,
  onOpenConversation,
  workItem
}: WorkItemViewProps): React.JSX.Element {
  const [assistanceMode, setAssistanceMode] = useTabValue(
    'work-item-assistance',
    workItem.assistanceMode
  )
  const [description, setDescription] = useTabValue('work-item-description', workItem.description)
  const [name, setName] = useTabValue('work-item-name', workItem.name)
  const [nameError, setNameError] = useState<string>()
  const [conversationError, setConversationError] = useState<string>()
  const hasExecutionProposal = Boolean(getLatestExecutionProposal(workItem))

  const save = async (): Promise<string | null> => {
    if (!name.trim()) return 'Work item name is required'
    const error = await onEdit(name.trim(), description, assistanceMode)
    if (!error) setName(name.trim())
    return error
  }
  useTabGuard('work-item-edit', {
    dirty:
      name !== workItem.name ||
      description !== workItem.description ||
      assistanceMode !== workItem.assistanceMode,
    save,
    discard: () => {
      setName(workItem.name)
      setDescription(workItem.description)
      setAssistanceMode(workItem.assistanceMode)
    }
  })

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
    <main className="mx-auto w-full max-w-4xl">
      <BackButton onClick={onClose}>View Project Board</BackButton>
      <Title order={1}>Edit Work Item</Title>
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
          <WorkItemTimeline entries={workItem.timeline} />
        </Stack>
      </form>
    </main>
  )
}
