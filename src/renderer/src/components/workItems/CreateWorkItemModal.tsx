import { workItemLifecycleStates } from '../../../../shared/workItems/workItemLifecycle'
import { savedFlag, savedText } from '../../utils/savedValues'
import { z } from 'zod'
import type { CreateWorkItemRequest, Project } from '../../../../shared/projects'
import { WorkItemStatusPicker } from './WorkItemStatusPicker'
import { Button, Modal, Select, Stack } from '@mantine/core'
import { CaretDownIcon, XIcon } from '@phosphor-icons/react'
import { WorkItemFormFields } from './WorkItemFormFields'
import { useTabActive, useTabGuard, useTabDraft } from '../workbench/tabContext'
import { useState, type SubmitEvent } from 'react'

const savedStatusSchema = z.enum(workItemLifecycleStates)

interface CreateWorkItemModalProps {
  onClose: () => void
  onCreate: (request: CreateWorkItemRequest) => Promise<string | null>
  projectId: string
  projects: Project[]
  opened: boolean
}

function ProjectPicker({
  projects,
  value,
  onChange
}: {
  projects: Project[]
  value: string
  onChange: (id: string) => void
}): React.JSX.Element {
  return (
    <Select
      aria-label="Project"
      label="Project"
      className="self-start max-w-full"
      styles={{
        input: { fieldSizing: 'content', width: 'auto', maxWidth: '100%' },
        dropdown: { maxWidth: 'calc(100vw - 2rem)' }
      }}
      comboboxProps={{ width: 'max-content', position: 'bottom-start' }}
      data={projects.map(({ id, name }) => ({ value: id, label: name }))}
      value={value}
      onChange={(id) => {
        if (id) onChange(id)
      }}
      allowDeselect={false}
      searchable
      placeholder="Select a project"
      rightSection={<CaretDownIcon aria-hidden size={14} className="text-foreground-secondary" />}
      rightSectionPointerEvents="none"
      classNames={{
        input: '!bg-background !text-foreground !border-foreground-secondary/30',
        dropdown: '!bg-background !border-foreground-secondary',
        option: '!text-foreground hover:!bg-background-secondary'
      }}
    />
  )
}

interface WorkItemCreator {
  assistanceMode: boolean
  description: string
  name: string
  nameError: string | undefined
  selectedProjectId: string
  status: CreateWorkItemRequest['lifecycleState']
  close: () => void
  createWorkItem: (event: SubmitEvent<HTMLFormElement>) => Promise<void>
  setAssistanceMode: (enabled: boolean) => void
  setDescription: (description: string) => void
  setName: (name: string) => void
  setNameError: (error: string | undefined) => void
  setSelectedProjectId: (id: string) => void
  setStatus: (status: CreateWorkItemRequest['lifecycleState']) => void
}

function useWorkItemCreator({
  onClose,
  onCreate,
  projectId,
  projects
}: CreateWorkItemModalProps): WorkItemCreator {
  const [assistanceMode, setAssistanceMode] = useTabDraft(
    'new-work-item-assistance',
    savedFlag,
    false
  )
  const [description, setDescription] = useTabDraft('new-work-item-description', savedText, '')
  const [name, setName] = useTabDraft('new-work-item-name', savedText, '')
  const [selectedProjectId, setSelectedProjectId] = useTabDraft(
    'new-work-item-project',
    savedText,
    projectId
  )
  const [status, setStatus] = useTabDraft('new-work-item-status', savedStatusSchema, 'draft')
  const [nameError, setNameError] = useState<string>()

  const close = (): void => {
    setSelectedProjectId(projectId)
    setStatus('draft')
    setAssistanceMode(false)
    setDescription('')
    setName('')
    setNameError(undefined)
    onClose()
  }

  const save = async (): Promise<string | null> => {
    if (!name.trim()) return 'Work item name is required'
    if (!projects.some(({ id }) => id === selectedProjectId)) return 'Select an available project'
    const error = await onCreate({
      action: 'createWorkItem',
      projectId: selectedProjectId,
      name: name.trim(),
      description,
      assistanceMode,
      lifecycleState: assistanceMode ? 'draft' : status
    })
    if (!error) close()
    return error
  }
  useTabGuard('new-work-item', {
    dirty:
      !!name ||
      !!description ||
      assistanceMode ||
      status !== 'draft' ||
      selectedProjectId !== projectId,
    describe: () => ({
      id: 'new-work-item',
      name: name.trim() || 'Untitled Work Item',
      type: 'New Work Item',
      project: projects.find(({ id }) => id === selectedProjectId)?.name,
      changes: []
    }),
    creates: true,
    save,
    keep: () => null,
    discard: close
  })
  const createWorkItem = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const error = await save()
    if (error) setNameError(error)
  }

  return {
    assistanceMode,
    description,
    name,
    nameError,
    selectedProjectId,
    status,
    close,
    createWorkItem,
    setAssistanceMode,
    setDescription,
    setName,
    setNameError,
    setSelectedProjectId,
    setStatus
  }
}

function CreationFields({ creator }: { creator: WorkItemCreator }): React.JSX.Element {
  return (
    <WorkItemFormFields
      assistanceMode={creator.assistanceMode}
      description={creator.description}
      name={creator.name}
      nameError={creator.nameError}
      onAssistanceModeChange={(enabled) => {
        creator.setAssistanceMode(enabled)
        if (enabled) creator.setStatus('draft')
      }}
      statusPicker={
        <WorkItemStatusPicker
          disabled={creator.assistanceMode}
          value={creator.status}
          onChange={creator.setStatus}
        />
      }
      onDescriptionChange={creator.setDescription}
      onNameChange={(name) => {
        creator.setName(name)
        creator.setNameError(undefined)
      }}
    />
  )
}

export function CreateWorkItemModal(props: CreateWorkItemModalProps): React.JSX.Element {
  const active = useTabActive()
  const creator = useWorkItemCreator(props)
  return (
    <Modal
      centered
      size="lg"
      onClose={creator.close}
      opened={props.opened && active}
      removeScrollProps={{ removeScrollBar: false }}
      title="New Work Item"
      padding="lg"
      radius="lg"
      overlayProps={{ color: 'var(--color-background)', backgroundOpacity: 0.8, blur: 4 }}
      closeButtonProps={{ icon: <XIcon aria-hidden size={18} /> }}
      classNames={{
        content: 'create-work-item-modal',
        header: 'create-work-item-modal-header',
        title: '!text-lg !font-semibold',
        close: '!text-foreground hover:!bg-foreground-secondary/20'
      }}
    >
      <form onSubmit={creator.createWorkItem}>
        <Stack gap="lg">
          <ProjectPicker
            projects={props.projects}
            value={creator.selectedProjectId}
            onChange={creator.setSelectedProjectId}
          />
          <CreationFields creator={creator} />
          <Button
            className="self-end !bg-foreground !text-background hover:!bg-foreground-secondary disabled:!bg-background disabled:!text-foreground-secondary"
            disabled={
              !creator.name.trim() ||
              !props.projects.some(({ id }) => id === creator.selectedProjectId)
            }
            type="submit"
          >
            Create Work Item
          </Button>
        </Stack>
      </form>
    </Modal>
  )
}
