import { Button, Code, Group, Stack, Text } from '@mantine/core'
import { FileIcon, FolderIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { WorkspaceToolReply } from '../../../shared/workspaceTools'
import { useSupportingPanel } from './supportingPanelContext'
import { useWorkspaceRead } from './useWorkspaceRead'

export interface WorkspaceScope {
  projectId: string
  workItemId: string | null
}
type WorkspaceFile = NonNullable<Extract<WorkspaceToolReply, { ok: true }>['files']>[number]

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

function FileEntry({
  file,
  scope,
  navigate
}: {
  file: WorkspaceFile
  scope: WorkspaceScope
  navigate: (path: string) => void
}): React.JSX.Element {
  const { show } = useSupportingPanel()
  const open = (): void => {
    if (file.directory) navigate(file.path)
    else
      show({
        id: `file:${scope.projectId}:${scope.workItemId}:${file.path}`,
        title: file.name,
        content: <WorkspaceFilePreview scope={scope} path={file.path} />
      })
  }
  return (
    <Button
      className="!justify-start !bg-background !text-foreground"
      size="xs"
      leftSection={
        file.directory ? <FolderIcon aria-hidden size={16} /> : <FileIcon aria-hidden size={16} />
      }
      onClick={open}
    >
      {file.name}
    </Button>
  )
}

function FileList({
  reply,
  scope,
  navigate
}: {
  reply: WorkspaceToolReply | null
  scope: WorkspaceScope
  navigate: (path: string) => void
}): React.JSX.Element {
  if (!reply) return <Text size="sm">Loading files…</Text>
  if (!reply.ok)
    return (
      <Text role="alert" size="sm">
        {reply.error}
      </Text>
    )
  if (!reply.files?.length) return <Text size="sm">This folder is empty.</Text>
  return (
    <>
      {reply.files.map((file) => (
        <FileEntry key={file.path} file={file} scope={scope} navigate={navigate} />
      ))}
    </>
  )
}

function FileNavigation({
  path,
  onNavigate,
  onRefresh
}: {
  path: string
  onNavigate: (path: string) => void
  onRefresh: () => void
}): React.JSX.Element {
  return (
    <>
      <Group justify="space-between">
        <Text size="xs" className="!text-foreground-secondary break-all">
          {path || 'Workspace files'}
        </Text>
        <Button size="compact-xs" className="sidebar-button" variant="subtle" onClick={onRefresh}>
          Refresh files
        </Button>
      </Group>
      {path && (
        <Button
          size="xs"
          className="sidebar-button"
          variant="subtle"
          onClick={() => onNavigate(path.split('/').slice(0, -1).join('/'))}
        >
          Parent folder
        </Button>
      )}
    </>
  )
}

export function WorkspaceFiles({ scope }: { scope: WorkspaceScope }): React.JSX.Element {
  const [path, setPath] = useState('')
  const [revision, setRevision] = useState(0)
  const reply = useWorkspaceRead(scope, 'files', path, revision)
  return (
    <Stack gap="xs">
      <FileNavigation
        path={path}
        onNavigate={setPath}
        onRefresh={() => setRevision((value) => value + 1)}
      />
      <FileList reply={reply} scope={scope} navigate={setPath} />
    </Stack>
  )
}
