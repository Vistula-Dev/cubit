import { Button, Text } from '@mantine/core'
import { useContext, useState } from 'react'
import type { DiffScope, WorkspaceFileChange } from '../../../../shared/workspaceTools'
import { formatFileSize } from '../../utils/formatFileSize'
import { useVisibleQuery } from '../../utils/useVisibleQuery'
import { secondaryClass } from '../controlClasses'
import { DiffCounts } from '../DiffCounts'
import { DiffFile, DiffText } from '../GitDiff'
import { SupportingPanelVisible } from '../workbench/supportingPanelContext'
import { requestWorkspace, type WorkspaceScope } from './useWorkspaceQuery'

interface FileDiffProps {
  scope: WorkspaceScope
  diffScope: DiffScope
  file: WorkspaceFileChange
}

const kindLabels: Partial<Record<WorkspaceFileChange['kind'], string>> = {
  added: 'New',
  deleted: 'Deleted',
  renamed: 'Renamed',
  conflicted: 'In conflict'
}

function FileContent({ scope, diffScope, file }: FileDiffProps): React.JSX.Element {
  const { id, path, previousPath, kind } = file
  const visible = useContext(SupportingPanelVisible)
  const [retries, setRetries] = useState(0)
  const reply = useVisibleQuery(
    JSON.stringify([scope.projectId, scope.workItemId, diffScope, path]),
    () => requestWorkspace({ ...scope, action: 'fileDiff', scope: diffScope, path, previousPath }),
    visible,
    undefined,
    `${id}:${retries}`
  )
  if (!reply)
    return (
      <Text p="xs" size="sm">
        Loading diff…
      </Text>
    )
  if (!reply.ok)
    return (
      <div role="alert" className="flex items-center gap-2 p-2">
        <Text size="sm" className="min-w-0 flex-1 break-words">
          {reply.error}
        </Text>
        <Button
          className={secondaryClass}
          onClick={() => setRetries((value) => value + 1)}
          size="xs"
        >
          Try again
        </Button>
      </div>
    )
  if (!reply.content.shown)
    return (
      <Text p="xs" size="sm">
        Content not shown ({formatFileSize(reply.content.sizeBytes)})
      </Text>
    )
  return (
    <DiffText
      diff={reply.content.text}
      empty={kind === 'conflicted' ? 'This conflict has no diff to show.' : 'No changes.'}
    />
  )
}

function FileChangeLabel({ file }: { file: WorkspaceFileChange }): React.JSX.Element {
  const label = kindLabels[file.kind]
  return (
    <span className="ml-2 inline-flex gap-2 whitespace-nowrap">
      {label && (
        <span className={file.kind === 'conflicted' ? 'text-danger' : 'text-foreground-secondary'}>
          {label}
        </span>
      )}
      {file.added !== null && file.removed !== null && (
        <DiffCounts added={file.added} removed={file.removed} />
      )}
    </span>
  )
}

/** One changed file, whose diff is read when it is opened. */
export function WorkspaceFileDiff(props: FileDiffProps): React.JSX.Element {
  const { file } = props
  const [open, setOpen] = useState(false)
  return (
    <DiffFile
      fileName={file.path}
      title={file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}
      details={<FileChangeLabel file={file} />}
      open={open}
      onOpenChange={setOpen}
    >
      <FileContent {...props} />
    </DiffFile>
  )
}
