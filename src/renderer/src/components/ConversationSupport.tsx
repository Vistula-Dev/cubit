import { Button, Group, Stack, Text } from '@mantine/core'
import { FileIcon, GitDiffIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { Conversation, ConversationReply } from '../../../shared/conversations'
import { providerNames } from '../../../shared/providers'
import type { Project } from '../models/Project'
import type { WorkItem } from '../models/WorkItem'
import { AttachmentPreview } from './AttachmentPreview'
import GitDiff from './GitDiff'
import { useSupportingPanel } from './supportingPanelContext'
import { WorkspaceFiles, type WorkspaceScope } from './WorkspaceFiles'
import { WorkspaceDiff } from './WorkspaceDiff'

export function SavedAttachmentPreview({
  conversationId,
  turnId,
  index
}: {
  conversationId: string
  turnId: string
  index: number
}): React.JSX.Element {
  const [reply, setReply] = useState<ConversationReply | null>(null)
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
      attachment={reply?.ok ? (reply.attachment ?? null) : null}
      error={error ?? (reply && !reply.ok ? reply.error : undefined)}
      loading={!reply && !error}
    />
  )
}

function ContextField({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <Stack gap={2}>
      <Text className="!text-foreground-secondary" size="xs">
        {label}
      </Text>
      <Text className="break-all" size="sm">
        {value}
      </Text>
    </Stack>
  )
}

function RunContext({ conversation }: { conversation?: Conversation }): React.JSX.Element {
  const run = conversation?.implementationRun
  return (
    <>
      {conversation?.target && (
        <ContextField
          label="Model"
          value={`${providerNames[conversation.target.providerId]} · ${conversation.target.modelId}`}
        />
      )}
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
      <ContextField label="Project" value={project?.name ?? 'No project selected'} />
      <ContextField label="Work Item" value={workItem?.name ?? 'No linked Work Item'} />
      {workItem && <ContextField label="Stage" value={workItem.lifecycleState} />}
      {project && <ContextField label="Repository" value={project.repositoryLocation} />}
      {workItem?.workspace && <ContextField label="Branch" value={workItem.workspace.branch} />}
      <RunContext conversation={conversation} />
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

export function ConversationChanges({
  conversation,
  scope,
  hasBase = false
}: {
  conversation?: Conversation
  scope?: WorkspaceScope
  hasBase?: boolean
}): React.JSX.Element {
  const { show } = useSupportingPanel()
  const changes =
    conversation?.turns.flatMap((turn, index) =>
      turn.diff?.trim() ? [{ turn, number: index + 1 }] : []
    ) ?? []
  return (
    <Stack gap="xs">
      {scope && <WorkspaceDiff scope={scope} hasBase={hasBase} />}
      <Text className="!text-foreground-secondary" size="xs">
        Recorded changes by conversation turn
      </Text>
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
              content: <GitDiff diff={turn.diff!} empty="No diff." fileName={`Turn ${number}`} />
            })
          }
          size="xs"
        >
          Open changes from turn {number}
        </Button>
      ))}
    </Stack>
  )
}

function AttachmentList({ conversation }: { conversation?: Conversation }): React.JSX.Element {
  const { show } = useSupportingPanel()
  const attachments =
    conversation?.turns.flatMap((turn) =>
      turn.attachmentNames.map((name, index) => ({ turnId: turn.id, name, index }))
    ) ?? []
  return (
    <Stack gap="xs">
      <Text className="!text-foreground-secondary" size="xs">
        Conversation attachments
      </Text>
      {!attachments.length && <Text size="sm">No attachments in this conversation.</Text>}
      {attachments.map(({ turnId, name, index }) => (
        <Button
          className="!justify-start !bg-background !text-foreground hover:!bg-foreground-secondary/20"
          key={`${turnId}:${index}`}
          leftSection={<FileIcon aria-hidden size={16} />}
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
          size="xs"
        >
          {name}
        </Button>
      ))}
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
      <AttachmentList conversation={conversation} />
      {changedFiles.length > 0 && (
        <Text className="!text-foreground-secondary" mt="sm" size="xs">
          Files changed in the latest Run
        </Text>
      )}
      {changedFiles.map((name) => (
        <Group gap="xs" key={name} wrap="nowrap">
          <FileIcon aria-hidden size={14} />
          <Text className="break-all" size="xs">
            {name}
          </Text>
        </Group>
      ))}
    </Stack>
  )
}
