import { Button, Stack, Text } from '@mantine/core'
import type { GitHubPreview } from '../../../../shared/integrations/github/contracts'
import { GitHubActionModal, type GitHubPublicationModalProps } from './GitHubActionModal'
import { GitHubPublicationSummary } from './GitHubPublicationSummary'
import { PushProgress } from './PushProgress'
import { useGitHubAction } from './useGitHub'
import { useGitHubPush } from './useGitHubPush'
import { buttonClass } from '../../components/controlClasses'

interface PublishProps extends GitHubPublicationModalProps {
  publishedCommit?: string | null
}

function BranchPublication({
  preview,
  ...props
}: PublishProps & { preview: GitHubPreview }): React.JSX.Element {
  const action = useGitHubAction()
  const push = useGitHubPush(props.workItemId)
  const receipt = push?.receipt
  // A push without a certain success is checked or repeated instead of being started again.
  const open =
    receipt?.push?.commit === preview.approval.headCommit && receipt.state !== 'confirmed'
  const published = props.publishedCommit === preview.approval.headCommit
  const publish = async (): Promise<void> => {
    const reply = await action.run({
      action: 'publish',
      projectId: props.projectId,
      workItemId: props.workItemId,
      approval: preview.approval
    })
    if (reply) {
      props.onPublished()
      props.onClose()
    }
  }
  return (
    <Stack gap="sm">
      <GitHubPublicationSummary preview={preview} />
      <Text size="xs" className="!text-foreground-secondary">
        This will push the accepted changes to GitHub and run hooks. No PR will be created yet.
      </Text>
      {(push?.step || open) && <PushProgress push={push} onChecked={props.onPublished} />}
      {!open && (
        <Button
          className={buttonClass}
          disabled={action.busy || published || !preview.commits.length}
          onClick={() => void publish()}
        >
          {published ? 'Changes pushed' : 'Push changes'}
        </Button>
      )}
      {action.error && action.error !== receipt?.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  )
}

export function GitHubPublishModal(props: PublishProps): React.JSX.Element {
  return (
    <GitHubActionModal {...props} title="Publish branch">
      {(preview) => <BranchPublication {...props} preview={preview} />}
    </GitHubActionModal>
  )
}
