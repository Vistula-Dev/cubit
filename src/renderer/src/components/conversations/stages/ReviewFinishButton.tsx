import { Button } from '@mantine/core'
import { ArrowRightIcon, GitPullRequestIcon } from '@phosphor-icons/react'
import type { Conversation } from '../../../../../shared/conversations'
import type { WorkItemData } from '../../../../../shared/projects'
import { useOpenPlace } from '../../navigation/placeContext'

interface ReviewFinishButtonProps {
  conversation: Conversation
  active: boolean
  busy: boolean
  primary: boolean
  delivery: 'local' | 'github' | undefined
  connected: boolean
  checking: boolean
  error: string | null
  workItem: WorkItemData
  finish: () => Promise<void>
}

function finishLabel(
  { delivery, checking, workItem }: ReviewFinishButtonProps,
  setup: boolean
): string {
  if (!delivery) return 'Choose delivery'
  if (checking) return 'Checking GitHub…'
  if (setup) return 'Set up pull requests'
  return delivery === 'github'
    ? 'Prepare pull request…'
    : `Merge into ${workItem.workspace?.sourceBranch ?? 'source branch'}…`
}

export function ReviewFinishButton(props: ReviewFinishButtonProps): React.JSX.Element {
  const {
    conversation,
    active,
    busy,
    primary,
    delivery,
    connected,
    checking,
    error,
    workItem,
    finish
  } = props
  const openPlace = useOpenPlace()
  const setup = !delivery || (delivery === 'github' && !connected && !checking && !error)
  const turn = conversation.turns.at(-1)
  const needsReport = turn?.status !== 'completed' || turn.runId !== conversation.reviewRun?.id
  return (
    <Button
      radius="xl"
      className={
        primary
          ? '!bg-foreground !px-3 !text-sm !text-background disabled:!opacity-50'
          : '!bg-background-secondary !px-3 !text-sm !text-foreground disabled:!opacity-50'
      }
      loading={busy}
      disabled={active || busy || checking || !!error || needsReport}
      rightSection={
        delivery === 'github' ? <GitPullRequestIcon aria-hidden /> : <ArrowRightIcon aria-hidden />
      }
      onClick={() =>
        setup
          ? void openPlace({
              kind: 'projectSettings',
              projectId: workItem.projectId,
              section: delivery ? 'github' : 'delivery'
            })
          : void finish()
      }
    >
      {finishLabel(props, setup)}
    </Button>
  )
}
