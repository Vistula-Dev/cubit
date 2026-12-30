import { ConversationTime } from './TurnTime'
import { Badge, Button, Divider, Group, Stack, Text } from '@mantine/core'
import { CpuIcon, FoldersIcon, GitDiffIcon, PaperclipIcon, type Icon } from '@phosphor-icons/react'
import { lazy, Suspense, useEffect, useState } from 'react'
import {
  steeredMessages,
  type Conversation,
  type ConversationReply
} from '../../../../shared/conversations'
import { providerNames } from '../../../../shared/providers'
import type { Project } from '../../../../shared/projects'
import type { WorkItem } from '../../models/WorkItem'
import { getKanbanColumn } from '../../models/kanban'
import { AttachmentPreview } from './AttachmentPreview'
import { FileTypeIcon, FileViewerRow } from '../FileViewerRow'
import { useSupportingPanel } from '../workbench/supportingPanelContext'
import type { WorkspaceScope } from '../workspaceTools/useWorkspaceQuery'
import { WorkspaceFiles } from '../workspaceTools/WorkspaceFiles'

const GitDiff = lazy(() => import('../GitDiff').then(({ GitDiff }) => ({ default: GitDiff })))
const WorkspaceDiff = lazy(() =>
  import('../workspaceTools/WorkspaceDiff').then(({ WorkspaceDiff }) => ({
    default: WorkspaceDiff
  }))
)

export function SavedAttachmentPreview({
  conversationId,
  turnId,
  index
}: {
  conversationId: string
  turnId: string
  index: number
}): React.JSX.Element {
  const [reply, setReply] = useState<ConversationReply<'readAttachment'> | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void window.api.conversations
      .request({ action: 'readAttachment', conversationId, turnId, index })
      .then((result) => {
        if (!cancelled) setReply(result)
      })
      .catch(() => {
        if (!cancelled) setError('Attachment could not be opened.')
      })
    return () => {
      cancelled = true
    }
  }, [conversationId, turnId, index])
  return (
    <AttachmentPreview
      attachment={reply?.ok ? reply.attachment : null}
      error={error ?? (reply && !reply.ok ? reply.error : undefined)}
      loading={!reply && !error}
    />
  )
}

function ContextField({
  label,
  value,
  icon: Icon
}: {
  label: string
  value: string
  icon?: Icon
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <Group gap="xs" wrap="nowrap" className="text-foreground-secondary">
        {Icon && <Icon aria-hidden size={16} className="shrink-0" />}
        <Text size="xs">{label}</Text>
      </Group>
      <Text className="break-all" size="sm">
        {value}
      </Text>
    </Stack>
  )
}

function RunContext({ conversation }: { conversation?: Conversation }): React.JSX.Element {
  const run = conversation?.reviewRun ?? conversation?.implementationRun
  return (
    <>
      {conversation && <ConversationTime conversation={conversation} />}
      <ContextField label="Run status" value={run?.status ?? 'No Implementation Run'} />
      {run && (
        <ContextField
          label="Access"
          value={`${run.profile.accessScope} · ${run.profile.interactionMode}`}
        />
      )}
    </>
  )
}

function TaskContextHeading({
  project,
  workItem
}: {
  project?: Project
  workItem?: WorkItem
}): React.JSX.Element {
  const column = workItem ? getKanbanColumn(workItem.lifecycleState) : undefined
  return (
    <Stack gap="xs">
      {project && (
        <Text size="xs" className="!text-foreground-secondary">
          {project.name}
        </Text>
      )}
      {workItem && column && (
        <>
          <Text size="lg" fw={600} className="!text-foreground break-words">
            {workItem.name}
          </Text>
          <Badge
            className="self-start"
            style={{
              backgroundColor: column.badgeColor ?? column.color,
              color: 'var(--color-on-accent)'
            }}
          >
            {workItem.lifecycleState}
          </Badge>
        </>
      )}
    </Stack>
  )
}

export function ConversationTaskContext({
  conversation,
  project,
  workItem,
  onOpenWorkItem
}: {
  conversation?: Conversation
  project?: Project
  workItem?: WorkItem
  onOpenWorkItem: (workItem: WorkItem) => void
}): React.JSX.Element {
  return (
    <Stack gap="sm">
      {(project || workItem) && <TaskContextHeading project={project} workItem={workItem} />}
      {project?.repositoryLocation && (
        <ContextField label="Repository" value={project.repositoryLocation} icon={FoldersIcon} />
      )}
      {workItem?.workspace && <ContextField label="Branch" value={workItem.workspace.branch} />}
      {conversation?.target && (
        <ContextField
          label="Model target"
          icon={CpuIcon}
          value={`${providerNames[conversation.target.providerId]} · ${conversation.target.modelId}`}
        />
      )}
      {conversation && <RunContext conversation={conversation} />}
      {workItem && (
        <Button
          className="!bg-background !text-foreground hover:!bg-foreground-secondary/20"
          onClick={() => onOpenWorkItem(workItem)}
          size="xs"
        >
          Open Work Item
        </Button>
      )}
    </Stack>
  )
}

function ChangesByTurn({ conversation }: { conversation?: Conversation }): React.JSX.Element {
  const { show } = useSupportingPanel()
  const changes =
    conversation?.turns.flatMap((turn, index) =>
      turn.diff?.trim() ? [{ turn, number: index + 1 }] : []
    ) ?? []
  return (
    <details>
      <summary className="cursor-pointer text-foreground-secondary">
        <Text span size="sm">
          Changes by turn
        </Text>
      </summary>
      <Stack gap="xs" mt="xs">
        {!changes.length && <Text size="sm">No recorded changes yet.</Text>}
        {changes.map(({ turn, number }) => (
          <Button
            className="!bg-background !text-foreground hover:!bg-foreground-secondary/20"
            key={turn.id}
            leftSection={<GitDiffIcon aria-hidden size={16} />}
            onClick={() =>
              show({
                id: `turn:${conversation!.id}:${turn.id}`,
                title: `Turn ${number} diff`,
                content: (
                  <Suspense fallback={<Text>Loading diff...</Text>}>
                    <GitDiff diff={turn.diff!} empty="No diff." fileName={`Turn ${number}`} />
                  </Suspense>
                )
              })
            }
            size="xs"
          >
            Open changes from turn {number}
          </Button>
        ))}
      </Stack>
    </details>
  )
}

export function ConversationChanges({
  conversation,
  scope,
  hasBase = false
}: {
  conversation?: Conversation
  scope?: WorkspaceScope
  hasBase?: boolean
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      {scope && (
        <Suspense fallback={<Text>Loading diff...</Text>}>
          <WorkspaceDiff scope={scope} hasBase={hasBase} />
        </Suspense>
      )}
      <ChangesByTurn conversation={conversation} />
    </Stack>
  )
}

function AttachmentList({ conversation }: { conversation?: Conversation }): React.JSX.Element {
  const { show } = useSupportingPanel()
  const attachments =
    conversation?.turns.flatMap((turn) =>
      [turn, ...steeredMessages(turn)].flatMap(({ id, attachmentNames = [] }) =>
        attachmentNames.map((name, index) => ({ turnId: id, name, index }))
      )
    ) ?? []
  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap" className="text-foreground-secondary">
        <PaperclipIcon aria-hidden size={16} className="shrink-0" />
        <Text size="xs">Conversation attachments</Text>
      </Group>
      {!attachments.length && <Text size="sm">No attachments in this conversation.</Text>}
      <Stack gap={0}>
        {attachments.map(({ turnId, name, index }) => (
          <FileViewerRow
            name={name}
            key={`${turnId}:${index}`}
            onClick={() =>
              show({
                id: `attachment:${conversation!.id}:${turnId}:${index}`,
                title: name,
                content: (
                  <SavedAttachmentPreview
                    key={`${conversation!.id}:${turnId}:${index}`}
                    conversationId={conversation!.id}
                    turnId={turnId}
                    index={index}
                  />
                )
              })
            }
          />
        ))}
      </Stack>
    </Stack>
  )
}

export function ConversationFiles({
  conversation,
  scope
}: {
  conversation?: Conversation
  scope?: WorkspaceScope
}): React.JSX.Element {
  const changedFiles = conversation?.implementationRun?.stageResult?.changedFiles ?? []
  return (
    <Stack gap="xs">
      {scope && <WorkspaceFiles scope={scope} />}
      {scope && <Divider className="!border-foreground-secondary/20" />}
      <AttachmentList conversation={conversation} />
      {changedFiles.length > 0 && (
        <Text className="!text-foreground-secondary" mt="sm" size="xs">
          Files changed in the latest Run
        </Text>
      )}
      {changedFiles.map((name) => (
        <Group gap="xs" key={name} wrap="nowrap">
          <FileTypeIcon name={name} size={14} />
          <Text className="break-all" size="xs">
            {name}
          </Text>
        </Group>
      ))}
    </Stack>
  )
}
