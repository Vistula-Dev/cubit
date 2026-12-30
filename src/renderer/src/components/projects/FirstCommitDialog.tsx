import { Button, Checkbox, Group, ScrollArea, Stack, Text, TextInput } from '@mantine/core'
import type { SubmitEvent } from 'react'
import type { RepositoryState, RepositoryWithoutCommit } from '../../../../shared/projects'
import { useTrackedRequest } from '../../utils/useTrackedRequest'
import { DialogFrame } from '../ConfirmationModal'
import { buttonClass, inputClasses, secondaryClass } from '../controlClasses'

const shownFiles = 1000

interface FirstCommitDialogProps {
  projectId: string
  repository: RepositoryState
  onRefresh: () => Promise<void>
  onClose: () => void
}

function RepositoryFiles({ files }: Pick<RepositoryWithoutCommit, 'files'>): React.JSX.Element {
  if (!files)
    return <Text size="sm">The files could not be listed. They are left out of the commit.</Text>
  if (!files.length) return <Text size="sm">The folder has no files to include.</Text>
  return (
    <Stack gap="xs">
      <ScrollArea.Autosize mah={200} className="rounded border border-foreground-secondary/30">
        <ul aria-label="Files that are not ignored" className="m-0 list-none p-2 text-sm">
          {files.slice(0, shownFiles).map((file) => (
            <li key={file} className="break-all">
              {file}
            </li>
          ))}
          {files.length > shownFiles && <li>and {files.length - shownFiles} more</li>}
        </ul>
      </ScrollArea.Autosize>
      <Checkbox
        name="includeFiles"
        label={files.length === 1 ? 'Include this file' : `Include these ${files.length} files`}
        description="Files that you leave out stay as they are. Commit or ignore them before an implementation starts."
        classNames={{
          input: '!bg-background-secondary !border-foreground-secondary',
          icon: '!text-foreground',
          label: '!text-foreground',
          description: '!text-foreground-secondary'
        }}
      />
    </Stack>
  )
}

function RepositoryFact({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <Text size="sm" className="break-all">
      <span className="text-foreground-secondary">{label}:</span> {value}
    </Text>
  )
}

function FirstCommitFields({
  repository: { folder, branch, files }
}: {
  repository: RepositoryWithoutCommit
}): React.JSX.Element {
  return (
    <>
      <RepositoryFact label="Folder" value={folder} />
      <RepositoryFact label="Branch" value={branch} />
      <RepositoryFiles files={files} />
      <TextInput
        name="message"
        label="Commit message"
        defaultValue="Initial commit"
        required
        maxLength={10_000}
        classNames={inputClasses}
      />
    </>
  )
}

function FirstCommitForm({
  projectId,
  repository,
  onRefresh,
  onClose
}: FirstCommitDialogProps & { repository: RepositoryWithoutCommit }): React.JSX.Element {
  const { busy, error, track } = useTrackedRequest()
  const commit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const reply = await track(() =>
      window.api.projects.request({
        action: 'makeFirstCommit',
        projectId,
        message: String(data.get('message')),
        files: (data.has('includeFiles') && repository.files) || []
      })
    )
    // Without a new commit the dialog stays and shows what the repository looks like now.
    if (reply?.created) onClose()
    await onRefresh()
  }
  return (
    <form onSubmit={(event) => void commit(event)}>
      <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
        <Stack gap="sm">
          <FirstCommitFields repository={repository} />
          {error && (
            <Text role="alert" size="sm" className="whitespace-pre-wrap break-words">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button className={secondaryClass} onClick={onClose} type="button">
              Cancel
            </Button>
            <Button
              className={buttonClass}
              loading={busy}
              loaderProps={{ color: 'var(--color-background)' }}
              type="submit"
            >
              Make first commit
            </Button>
          </Group>
        </Stack>
      </fieldset>
    </form>
  )
}

export function FirstCommitDialog(props: FirstCommitDialogProps): React.JSX.Element {
  const { repository, onClose } = props
  return (
    <DialogFrame title="First commit" onClose={onClose}>
      {repository.status === 'noCommit' ? (
        <FirstCommitForm {...props} repository={repository} />
      ) : (
        <Stack gap="sm">
          <Text role="status">
            {repository.status === 'ready'
              ? 'This repository already has a commit. Nothing was changed.'
              : repository.reason}
          </Text>
          <Group justify="flex-end">
            <Button className={buttonClass} onClick={onClose}>
              Close
            </Button>
          </Group>
        </Stack>
      )}
    </DialogFrame>
  )
}
