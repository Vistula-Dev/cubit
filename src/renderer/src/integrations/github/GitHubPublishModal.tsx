import {
  Button,
  Checkbox,
  Code,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  TextInput
} from '@mantine/core'
import { useState } from 'react'
import type { GitHubPreview } from '../../../../shared/integrations/github/contracts'
import {
  githubButtonClass,
  githubInputClasses,
  useGitHubAction,
  useGitHubResource
} from './useGitHub'

interface PublishProps {
  projectId: string
  workItemId: string
  onClose: () => void
  onPublished: () => void
  hasPullRequest: boolean
}

function PublicationSummary({ preview }: { preview: GitHubPreview }): React.JSX.Element {
  const { binding, branch, headCommit } = preview.approval
  return (
    <Stack gap="xs">
      <Text size="sm">
        Publish to {binding.owner}/{binding.repository}
      </Text>
      <Text size="sm">Task branch: {branch}</Text>
      <Text size="sm">Pull request target: {binding.baseBranch}</Text>
      <Text size="xs">Accepted commit: {headCommit}</Text>
      <Text size="sm" fw={600}>
        Commits since this Work Item’s base
      </Text>
      <Code block className="!bg-background-secondary !text-foreground">
        {preview.commits || 'No new commits'}
      </Code>
      <Code block className="!bg-background-secondary !text-foreground">
        {preview.changedFiles || 'No file changes'}
      </Code>
      <Text size="xs">
        Publishing pushes this accepted commit using the repository’s Git credentials and runs local
        push hooks. It does not merge the PR.
      </Text>
    </Stack>
  )
}

function PullRequestFields({ preview }: { preview: GitHubPreview }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <TextInput
        label="Pull request title"
        classNames={githubInputClasses}
        name="title"
        required
        defaultValue={preview.title}
        maxLength={256}
      />
      <Textarea
        label="Pull request description"
        classNames={githubInputClasses}
        autosize
        minRows={5}
        maxRows={12}
        name="body"
        defaultValue={preview.body}
        maxLength={65000}
      />
      <Checkbox
        label="Create as draft"
        name="draft"
        defaultChecked
        classNames={{
          input: '!bg-background !border-foreground-secondary checked:!bg-foreground',
          icon: '!text-background',
          label: '!text-foreground'
        }}
      />
    </Stack>
  )
}

function PullRequestSubmit({
  published,
  busy,
  error
}: {
  published: boolean
  busy: boolean
  error: string
}): React.JSX.Element {
  return (
    <>
      <Button
        type="submit"
        className={githubButtonClass}
        disabled={!published || busy}
        loading={busy}
      >
        Create pull request
      </Button>
      {!published && (
        <Text size="xs" className="!text-foreground-secondary">
          Publish the branch above before creating your pull request.
        </Text>
      )}
      {error && <Text role="alert">{error}</Text>}
    </>
  )
}

function PullRequestForm({
  projectId,
  workItemId,
  onPublished,
  onClose,
  preview,
  published
}: PublishProps & {
  preview: GitHubPreview
  published: boolean
}): React.JSX.Element {
  const action = useGitHubAction()
  const create = async (form: HTMLFormElement): Promise<void> => {
    const fields = new FormData(form)
    const reply = await action.run({
      action: 'createPullRequest',
      projectId,
      workItemId,
      approval: preview.approval,
      title: String(fields.get('title') ?? ''),
      body: String(fields.get('body') ?? ''),
      draft: fields.has('draft')
    })
    if (reply.ok) {
      onPublished()
      onClose()
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void create(event.currentTarget)
      }}
    >
      <Stack gap="xs">
        <PullRequestFields preview={preview} />
        <PullRequestSubmit published={published} busy={action.busy} error={action.error} />
      </Stack>
    </form>
  )
}

function PublicationActions({
  projectId,
  workItemId,
  onPublished,
  onClose,
  hasPullRequest,
  preview
}: PublishProps & { preview: GitHubPreview }): React.JSX.Element {
  const [published, setPublished] = useState(false)
  const action = useGitHubAction()
  const publish = async (): Promise<void> => {
    const reply = await action.run({
      action: 'publish',
      projectId,
      workItemId,
      approval: preview.approval
    })
    if (reply.ok) {
      setPublished(true)
      onPublished()
    }
  }
  return (
    <Stack gap="sm">
      <PublicationSummary preview={preview} />
      <Group>
        <Button
          className={githubButtonClass}
          disabled={action.busy || published || !preview.commits}
          loading={action.busy}
          onClick={() => void publish()}
        >
          {published ? 'Branch published' : hasPullRequest ? 'Push changes' : 'Publish branch'}
        </Button>
      </Group>
      {action.error && <Text role="alert">{action.error}</Text>}
      {!hasPullRequest && (
        <PullRequestForm
          projectId={projectId}
          workItemId={workItemId}
          onPublished={onPublished}
          onClose={onClose}
          hasPullRequest={hasPullRequest}
          preview={preview}
          published={published}
        />
      )}
    </Stack>
  )
}

export function GitHubPublishModal(props: PublishProps): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({
    action: 'preview',
    projectId: props.projectId,
    workItemId: props.workItemId
  })
  return (
    <Modal
      opened
      onClose={props.onClose}
      title="Publish Work Item to GitHub"
      size="lg"
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: '!text-foreground'
      }}
    >
      {!reply ? (
        <Text>Checking accepted changes…</Text>
      ) : !reply.ok ? (
        <Stack gap="xs">
          <Text role="alert">{reply.error}</Text>
          <Button className={githubButtonClass} onClick={() => void refresh()}>
            Check again
          </Button>
        </Stack>
      ) : (
        reply.preview && (
          <PublicationActions
            key={JSON.stringify(reply.preview.approval)}
            {...props}
            preview={reply.preview}
          />
        )
      )}
    </Modal>
  )
}
