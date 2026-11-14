import { Button, Group, Modal, Select, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import type { GitHubPullRequestOption } from '../../../../shared/integrations/github/contracts'
import {
  githubButtonClass,
  githubInputClasses,
  githubSecondaryButtonClass,
  useGitHubAction,
  useGitHubResource
} from './useGitHub'

interface PickerProps {
  projectId: string
  workItemId: string
  onLinked: () => void
  onCreate: () => void
}

function PullRequestSelection({
  options,
  value,
  onChange,
  disabled
}: {
  options: GitHubPullRequestOption[]
  value: string | null
  onChange: (value: string | null) => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <Select
      label="Repository pull requests"
      description="Search open, closed and merged PRs by number, title or branch."
      searchable
      clearable
      clearButtonProps={{
        'aria-label': 'Clear PR selection',
        className: '!text-foreground !bg-background-secondary'
      }}
      disabled={disabled}
      placeholder="Search pull requests…"
      nothingFoundMessage="No matching pull requests"
      classNames={{
        ...githubInputClasses,
        dropdown: '!bg-background !text-foreground',
        option: '!text-foreground'
      }}
      value={value}
      onChange={onChange}
      data={options.map((pr) => ({
        value: String(pr.number),
        label: `#${pr.number} · ${pr.title} · ${pr.headBranch} → ${pr.baseBranch} · ${pr.draft ? 'Draft · ' : ''}${pr.state}`
      }))}
    />
  )
}

function SelectedPullRequest({
  pr,
  busy,
  onLink
}: {
  pr: GitHubPullRequestOption
  busy: boolean
  onLink: () => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Group>
        <Button
          component="a"
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          className={githubSecondaryButtonClass}
        >
          Open selected PR
        </Button>
        <Button
          className={githubButtonClass}
          disabled={busy || !pr.linkable}
          loading={busy}
          onClick={onLink}
        >
          Link pull request
        </Button>
      </Group>
      {!pr.linkable && (
        <Text size="sm">
          You can view this PR. Only a PR from this task’s repository and working branch can be
          linked to it.
        </Text>
      )}
    </Stack>
  )
}

function NewPullRequest({
  empty,
  busy,
  onCreate
}: {
  empty: boolean
  busy: boolean
  onCreate: () => void
}): React.JSX.Element {
  return (
    <>
      {empty && (
        <Text size="sm">
          No pull requests in this repository yet. Publish the task branch, then create a new PR.
        </Text>
      )}
      <Button className={githubSecondaryButtonClass} disabled={busy} onClick={onCreate}>
        Create a new PR for this task
      </Button>
    </>
  )
}

function PullRequestResults({
  options,
  ...props
}: PickerProps & { options: GitHubPullRequestOption[]; onClose: () => void }): React.JSX.Element {
  const [number, setNumber] = useState<string | null>(null)
  const selected = options.find((pr) => String(pr.number) === number)
  const action = useGitHubAction()
  const link = async (): Promise<void> => {
    if (!selected?.linkable) return
    const reply = await action.run({
      action: 'linkPullRequest',
      projectId: props.projectId,
      workItemId: props.workItemId,
      number: selected.number
    })
    if (reply.ok) {
      props.onLinked()
      props.onClose()
    }
  }
  return (
    <Stack gap="sm">
      <PullRequestSelection
        options={options}
        value={number}
        onChange={setNumber}
        disabled={action.busy}
      />
      {selected && (
        <SelectedPullRequest pr={selected} busy={action.busy} onLink={() => void link()} />
      )}
      {action.error && <Text role="alert">{action.error}</Text>}
      <NewPullRequest
        empty={!options.length}
        busy={action.busy}
        onCreate={() => {
          props.onClose()
          props.onCreate()
        }}
      />
    </Stack>
  )
}

function PullRequestPickerContent(props: PickerProps & { onClose: () => void }): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({
    action: 'pullRequests',
    projectId: props.projectId,
    workItemId: props.workItemId
  })
  return (
    <Stack gap="sm">
      <Text size="sm">
        Pull requests from this Project’s repository. Finding a PR does not change it or its branch.
      </Text>
      {!reply ? (
        <Text>Loading repository pull requests…</Text>
      ) : !reply.ok ? (
        <Text role="alert">{reply.error}</Text>
      ) : reply.pullRequests ? (
        <PullRequestResults {...props} options={reply.pullRequests} />
      ) : (
        <Text role="alert">Could not load pull requests. Refresh the list to retry.</Text>
      )}
      <Group justify="space-between">
        <Button className={githubSecondaryButtonClass} onClick={() => void refresh()}>
          Refresh PR list
        </Button>
        <Button className={githubSecondaryButtonClass} onClick={props.onClose}>
          Cancel
        </Button>
      </Group>
    </Stack>
  )
}

function PullRequestPickerDialog(props: PickerProps & { onClose: () => void }): React.JSX.Element {
  return (
    <Modal
      opened
      title="Find a pull request"
      onClose={props.onClose}
      size="xl"
      closeButtonProps={{ 'aria-label': 'Close PR search' }}
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: '!text-foreground'
      }}
    >
      <PullRequestPickerContent {...props} />
    </Modal>
  )
}

export function GitHubPullRequestPicker(props: PickerProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button className={githubSecondaryButtonClass} onClick={() => setOpened(true)}>
        Link existing pull request
      </Button>
      {opened && <PullRequestPickerDialog {...props} onClose={() => setOpened(false)} />}
    </>
  )
}
