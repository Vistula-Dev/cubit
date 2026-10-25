import { Button, Checkbox, Stack, Text, Textarea, TextInput } from '@mantine/core'
import type { GitHubPreview } from '../../../../shared/integrations/github/contracts'
import { GitHubActionModal, type GitHubPublicationModalProps } from './GitHubActionModal'
import { GitHubPullRequestTarget } from './GitHubPullRequestTarget'
import {
  githubButtonClass,
  githubInputClasses,
  githubSecondaryButtonClass,
  useGitHubAction,
  useGitHubResource
} from './useGitHub'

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

interface CreatePullRequestProps extends GitHubPublicationModalProps {
  publishedCommit?: string | null
}

interface PullRequestFormProps extends CreatePullRequestProps {
  preview: GitHubPreview
}

interface PullRequestCreation {
  busy: boolean
  error: string
  create: (form: HTMLFormElement) => Promise<void>
}

function usePullRequestCreation(props: PullRequestFormProps): PullRequestCreation {
  const action = useGitHubAction()
  const create = async (form: HTMLFormElement): Promise<void> => {
    const fields = new FormData(form)
    if (props.publishedCommit !== props.preview.approval.headCommit) {
      const pushed = await action.run({
        action: 'publish',
        projectId: props.projectId,
        workItemId: props.workItemId,
        approval: props.preview.approval
      })
      if (!pushed.ok) return
      props.onPublished()
    }
    const result = await action.run({
      action: 'createPullRequest',
      projectId: props.projectId,
      workItemId: props.workItemId,
      approval: props.preview.approval,
      baseBranch: String(fields.get('baseBranch') ?? ''),
      title: String(fields.get('title') ?? ''),
      body: String(fields.get('body') ?? ''),
      draft: fields.has('draft')
    })
    if (result.ok) {
      props.onPublished()
      props.onClose()
    }
  }
  return { busy: action.busy, error: action.error, create }
}

function TargetBranches({
  resource,
  preview,
  targets
}: {
  resource: ReturnType<typeof useGitHubResource>
  preview: GitHubPreview
  targets: string[]
}): React.JSX.Element {
  if (!resource.reply) return <Text size="sm">Loading target branches...</Text>
  if (resource.reply.ok && targets.length)
    return <GitHubPullRequestTarget preview={preview} targets={targets} />
  return (
    <>
      <Text role="alert">
        {resource.reply.ok
          ? 'No target branches are available. Create a target branch on GitHub, then refresh.'
          : resource.reply.error}
      </Text>
      <Button className={githubSecondaryButtonClass} onClick={() => void resource.refresh()}>
        Retry loading branches
      </Button>
    </>
  )
}

function PullRequestForm({ preview, ...props }: PullRequestFormProps): React.JSX.Element {
  const resource = useGitHubResource({
    action: 'repository',
    projectId: props.projectId,
    remote: preview.approval.binding.remote
  })
  const action = usePullRequestCreation({ ...props, preview })
  const targets = resource.reply?.ok
    ? (resource.reply.branches ?? []).filter((branch) => branch !== preview.approval.branch)
    : []
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void action.create(event.currentTarget)
      }}
    >
      <Stack gap="xs">
        <TargetBranches resource={resource} preview={preview} targets={targets} />
        <PullRequestFields preview={preview} />
        {props.publishedCommit !== preview.approval.headCommit && (
          <Text size="xs" className="!text-foreground-secondary">
            This will push the accepted changes to the existing branch before creating the pull
            request.
          </Text>
        )}
        <Button
          type="submit"
          className={githubButtonClass}
          disabled={!targets.length || action.busy}
          loading={action.busy}
        >
          {props.publishedCommit !== preview.approval.headCommit
            ? 'Push changes and create pull request'
            : 'Create pull request'}
        </Button>
        {action.error && <Text role="alert">{action.error}</Text>}
      </Stack>
    </form>
  )
}

export function GitHubCreatePullRequestModal(props: CreatePullRequestProps): React.JSX.Element {
  return (
    <GitHubActionModal {...props} title="Create Pull Request">
      {(preview) => (
        <PullRequestForm key={JSON.stringify(preview.approval)} {...props} preview={preview} />
      )}
    </GitHubActionModal>
  )
}
