import { ActionIcon, Code, Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, FolderIcon, FolderOpenIcon, FoldersIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { WorkspaceToolReply } from '../../../shared/workspaceTools'
import { FileViewerRow } from './FileViewerRow'
import { useSupportingPanel } from './supportingPanelContext'
import { useWorkspaceRead } from './useWorkspaceRead'

export interface WorkspaceScope {
  projectId: string
  workItemId: string | null
}
type WorkspaceFile = NonNullable<Extract<WorkspaceToolReply, { ok: true }>['files']>[number]
interface FileTreeProps {
  scope: WorkspaceScope
  path: string
  revision: number
}

function WorkspaceFilePreview({
  scope,
  path
}: {
  scope: WorkspaceScope
  path: string
}): React.JSX.Element {
  const reply = useWorkspaceRead(scope, 'read', path)
  if (!reply) return <Text size="sm">Loading file…</Text>
  if (!reply.ok)
    return (
      <Text role="alert" size="sm">
        {reply.error}
      </Text>
    )
  return (
    <Code block className="!bg-background !text-foreground whitespace-pre overflow-x-auto">
      {reply.text}
    </Code>
  )
}

function DirectoryEntry({
  file,
  scope,
  revision
}: Omit<FileTreeProps, 'path'> & { file: WorkspaceFile }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const Icon = expanded ? FolderOpenIcon : FolderIcon
  return (
    <div>
      <FileViewerRow
        name={file.name}
        expanded={expanded}
        icon={<Icon aria-hidden size={16} className="shrink-0" />}
        onClick={() => setExpanded((value) => !value)}
      />
      {expanded && (
        <div className="ml-4 border-l border-foreground-secondary/20 pl-1">
          <FileTree scope={scope} path={file.path} revision={revision} />
        </div>
      )}
    </div>
  )
}

function FileEntry({
  file,
  scope,
  revision
}: Omit<FileTreeProps, 'path'> & { file: WorkspaceFile }): React.JSX.Element {
  const { show } = useSupportingPanel()
  if (file.directory) return <DirectoryEntry file={file} scope={scope} revision={revision} />
  return (
    <FileViewerRow
      name={file.name}
      onClick={() =>
        show({
          id: `file:${scope.projectId}:${scope.workItemId}:${file.path}`,
          title: file.name,
          content: <WorkspaceFilePreview scope={scope} path={file.path} />
        })
      }
    />
  )
}

function FileTree({ scope, path, revision }: FileTreeProps): React.JSX.Element {
  const reply = useWorkspaceRead(scope, 'files', path, revision)
  if (!reply) return <Text size="sm">Loading files…</Text>
  if (!reply.ok)
    return (
      <Text role="alert" size="sm">
        {reply.error}
      </Text>
    )
  if (!reply.files?.length) return <Text size="sm">This folder is empty.</Text>
  return (
    <Stack gap={0}>
      {reply.files.map((file) => (
        <FileEntry key={file.path} file={file} scope={scope} revision={revision} />
      ))}
    </Stack>
  )
}

export function WorkspaceFiles({ scope }: { scope: WorkspaceScope }): React.JSX.Element {
  const [revision, setRevision] = useState(0)
  return (
    <Stack gap="xs">
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap" className="text-foreground-secondary">
          <FoldersIcon aria-hidden size={16} className="shrink-0" />
          <Text size="xs">Workspace files</Text>
        </Group>
        <ActionIcon
          aria-label="Refresh files"
          size="sm"
          className="sidebar-button shrink-0"
          variant="subtle"
          onClick={() => setRevision((value) => value + 1)}
        >
          <ArrowClockwiseIcon aria-hidden size={16} />
        </ActionIcon>
      </Group>
      <FileTree
        key={`${scope.projectId}:${scope.workItemId}`}
        scope={scope}
        path=""
        revision={revision}
      />
    </Stack>
  )
}
