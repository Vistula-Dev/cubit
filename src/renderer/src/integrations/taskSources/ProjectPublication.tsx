import { useTaskSource } from './TaskSourceContext'
import { Button, Group, Modal, Stack, Table, Text } from '@mantine/core'
import { UploadSimpleIcon } from '@phosphor-icons/react'
import { useState, type ComponentType, type ReactNode } from 'react'
import { useTabActive } from '../../components/workbench/tabContext'
import { PublicationOutcomeCard, PublishForm } from './PublicationControls'
import { secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import { useTaskSourceControls, type TaskSourceControls } from './useTaskSourceControls'

export interface ProjectPublicationProps {
  projectId: string
  controls: TaskSourceControls
}
interface ImportSlot {
  /** The import control of a tracker whose tasks are imported from here. */
  ImportAction?: ComponentType<ProjectPublicationProps>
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

/** The frame of a dialog that sends requests to the tracker: it stays open until they finish. */
export function TaskSourceModal({
  title,
  opened,
  controls,
  onClose,
  children
}: {
  title: string
  opened: boolean
  controls: TaskSourceControls
  onClose: () => void
  children: ReactNode
}): React.JSX.Element {
  const active = useTabActive()
  return (
    <Modal
      opened={opened && active}
      onClose={() => {
        if (!controls.busy) onClose()
      }}
      title={title}
      size="lg"
      centered
      closeOnEscape={!controls.busy}
      closeOnClickOutside={!controls.busy}
      withCloseButton={!controls.busy}
    >
      <Stack gap="sm">
        {children}
        {controls.error && <Text role="alert">{controls.error}</Text>}
      </Stack>
    </Modal>
  )
}

export function PublicationModal({
  projectId,
  controls,
  opened,
  onClose,
  initialSelection
}: ProjectPublicationProps & {
  opened: boolean
  onClose: () => void
  initialSelection?: string[]
}): React.JSX.Element {
  return (
    <TaskSourceModal
      title="Publish work items"
      opened={opened}
      controls={controls}
      onClose={onClose}
    >
      <PublishForm projectId={projectId} controls={controls} initialSelection={initialSelection} />
    </TaskSourceModal>
  )
}

function PublicationActions({
  projectId,
  controls,
  ImportAction
}: ProjectPublicationProps & ImportSlot): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Group gap="sm">
        <Button
          className={secondaryClass}
          leftSection={<UploadSimpleIcon size={16} />}
          disabled={controls.busy}
          onClick={() => setOpened(true)}
        >
          Publish work items
        </Button>
        {ImportAction && <ImportAction projectId={projectId} controls={controls} />}
      </Group>
      <PublicationModal
        projectId={projectId}
        controls={controls}
        opened={opened}
        onClose={() => setOpened(false)}
      />
    </>
  )
}

export function ProjectPublication({
  projectId,
  ImportAction
}: { projectId: string } & ImportSlot): React.JSX.Element | null {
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
        <PublicationActions projectId={projectId} controls={controls} ImportAction={ImportAction} />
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
