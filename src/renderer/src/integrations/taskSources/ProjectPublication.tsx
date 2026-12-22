import { useTaskSource } from './TaskSourceContext'
import { Button, Group, Modal, Stack, Table, Text, TextInput } from '@mantine/core'
import { DownloadSimpleIcon, UploadSimpleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { LinkPreview } from '../../../../shared/integrations/taskSources/publication'
import { useTabActive } from '../../components/workspace/tabContext'
import { LinkReview, PublicationOutcomeCard, PublishForm } from './PublicationControls'
import { parseClickUpTask } from '../clickup/parseClickUpTask'
import { inputClasses, secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import { useTaskSourceControls, type TaskSourceControls } from './useTaskSourceControls'

interface ProjectPublicationProps {
  projectId: string
  controls: TaskSourceControls
}

function ImportTaskInput({
  projectId,
  controls,
  onPreview
}: ProjectPublicationProps & {
  onPreview: (preview: LinkPreview | null) => void
}): React.JSX.Element {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const load = async (): Promise<void> => {
    const taskId = parseClickUpTask(value)
    if (!taskId) {
      setError('Enter a ClickUp task URL or ID.')
      return
    }
    onPreview(null)
    const reply = await controls.run({ action: 'previewLink', projectId, taskId })
    if (reply.ok) onPreview(reply.linkPreview)
  }
  return (
    <Stack gap="sm">
      <TextInput
        spellCheck={false}
        label="ClickUp task URL or ID"
        classNames={inputClasses}
        value={value}
        disabled={controls.busy}
        error={error}
        onChange={(event) => {
          setValue(event.currentTarget.value)
          onPreview(null)
          setError('')
        }}
      />
      <Button
        className={secondaryClass}
        disabled={controls.busy || !value.trim()}
        onClick={() => void load()}
      >
        Preview task import
      </Button>
    </Stack>
  )
}

function ImportForm({
  projectId,
  controls,
  onClose
}: ProjectPublicationProps & { onClose: () => void }): React.JSX.Element {
  const [preview, setPreview] = useState<LinkPreview | null>(null)
  return (
    <Stack gap="sm">
      <ImportTaskInput projectId={projectId} controls={controls} onPreview={setPreview} />
      {preview && <LinkReview preview={preview} controls={controls} onClose={onClose} />}
    </Stack>
  )
}

function PublishedWorkItems({
  projectId,
  snapshot,
  controls
}: ProjectPublicationProps & { snapshot: TaskSourceSnapshot }): React.JSX.Element {
  const outcomes = snapshot.publications.filter(
    (item) => item.outcome.preview.projectId === projectId
  )
  return (
    <Stack gap="xs">
      <Text fw={600}>Published work items</Text>
      <Table
        aria-label="Published work items"
        classNames={{ tr: '!border-foreground-secondary/20' }}
      >
        <Table.Tbody>
          {!outcomes.length && (
            <Table.Tr>
              <Table.Td className="!text-foreground-secondary">
                No published work items yet.
              </Table.Td>
            </Table.Tr>
          )}
          {outcomes.map((item) => (
            <Table.Tr key={item.workItemId}>
              <Table.Td>
                <PublicationOutcomeCard {...item} controls={controls} bordered={false} />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  )
}

type PublicationModalKind = 'publish' | 'import' | null

export function PublicationModal({
  projectId,
  controls,
  modal,
  onClose,
  initialSelection
}: ProjectPublicationProps & {
  modal: PublicationModalKind
  onClose: () => void
  initialSelection?: string[]
}): React.JSX.Element {
  const active = useTabActive()
  return (
    <Modal
      opened={modal !== null && active}
      onClose={() => {
        if (!controls.busy) onClose()
      }}
      title={modal === 'publish' ? 'Publish work items' : 'Import ClickUp task'}
      size="lg"
      centered
      closeOnEscape={!controls.busy}
      closeOnClickOutside={!controls.busy}
      withCloseButton={!controls.busy}
    >
      <Stack gap="sm">
        {modal === 'publish' && (
          <PublishForm
            projectId={projectId}
            controls={controls}
            initialSelection={initialSelection}
          />
        )}
        {modal === 'import' && (
          <ImportForm projectId={projectId} controls={controls} onClose={onClose} />
        )}
        {controls.error && <Text role="alert">{controls.error}</Text>}
      </Stack>
    </Modal>
  )
}

function PublicationActions({ projectId, controls }: ProjectPublicationProps): React.JSX.Element {
  const { vendor } = useTaskSource()
  const [modal, setModal] = useState<PublicationModalKind>(null)
  return (
    <>
      <Group gap="sm">
        <Button
          className={secondaryClass}
          leftSection={<UploadSimpleIcon size={16} />}
          disabled={controls.busy}
          onClick={() => setModal('publish')}
        >
          Publish work items
        </Button>
        {vendor === 'clickup' && (
          <Button
            className={secondaryClass}
            leftSection={<DownloadSimpleIcon size={16} />}
            disabled={controls.busy}
            onClick={() => setModal('import')}
          >
            Import ClickUp task
          </Button>
        )}
      </Group>
      <PublicationModal
        projectId={projectId}
        controls={controls}
        modal={modal}
        onClose={() => setModal(null)}
      />
    </>
  )
}

export function ProjectPublication({ projectId }: { projectId: string }): React.JSX.Element | null {
  const controls = useTaskSourceControls()
  const { label } = useTaskSource()
  const snapshot = controls.snapshot
  if (!snapshot) return null
  const connected =
    snapshot.account &&
    snapshot.projects.find(({ id }) => id === projectId)?.binding?.accountId === snapshot.account.id
  return (
    <Stack component="section" aria-label={`${label} publication and linking`} gap="sm">
      <PublishedWorkItems projectId={projectId} snapshot={snapshot} controls={controls} />
      {connected ? (
        <PublicationActions projectId={projectId} controls={controls} />
      ) : (
        <Text size="sm">
          Connect the original {label} account and select a Project destination to publish, link, or
          reconcile.
        </Text>
      )}
      {controls.error && <Text role="alert">{controls.error}</Text>}
    </Stack>
  )
}
