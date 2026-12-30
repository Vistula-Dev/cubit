import { Anchor, Button, Group, Loader, Stack, Text } from '@mantine/core'
import { CheckCircleIcon, FloppyDiskIcon, QuestionIcon, type Icon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import type { GitHubPush, GitHubPushStep } from '../../../../shared/integrations/github/contracts'
import type { OperationReceipt } from '../../../../shared/operationReceipt'
import { secondaryClass } from '../../components/controlClasses'
import { useTrackedRequest } from '../../utils/useTrackedRequest'

const stepLabels: Record<GitHubPushStep, string> = {
  checking: 'Checking',
  pushing: 'Pushing',
  confirming: 'Confirming on GitHub'
}

function PushRow({
  icon,
  reason,
  children
}: {
  icon: ReactNode
  reason?: string | null
  children: ReactNode
}): React.JSX.Element {
  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap">
        <span className="shrink-0" aria-hidden="true">
          {icon}
        </span>
        {children}
      </Group>
      {reason && (
        <Text size="xs" className="!text-foreground-secondary break-words">
          {reason}
        </Text>
      )}
    </Stack>
  )
}

function PushedReceipt({ receipt }: { receipt: OperationReceipt }): React.JSX.Element {
  const { destination, push, remote } = receipt
  const count = push?.commits
  const commits = count ? ` ${count} ${count === 1 ? 'commit' : 'commits'}` : ''
  // A push that creates the branch sends no changes of the Work Item.
  const summary = push?.createsBranch ? 'Branch published' : `Pushed${commits}`
  return (
    <PushRow icon={<CheckCircleIcon size={18} />}>
      <Text size="sm" role="status" className="min-w-0 break-words">
        {summary} to {destination} at{' '}
        {remote ? (
          <Anchor
            href={remote.url}
            target="_blank"
            rel="noreferrer"
            size="sm"
            className="!text-foreground"
          >
            {remote.label}
          </Anchor>
        ) : (
          push?.commit.slice(0, 7)
        )}
      </Text>
    </PushRow>
  )
}

function OpenReceipt({
  receipt,
  onChecked
}: {
  receipt: OperationReceipt
  onChecked: () => void
}): React.JSX.Element {
  const { busy, error, track } = useTrackedRequest()
  const unknown = receipt.state === 'unknown'
  const StateIcon: Icon = unknown ? QuestionIcon : FloppyDiskIcon
  const { id, projectId, workItemId } = receipt
  const act = async (): Promise<void> => {
    if (unknown) {
      await track(() => window.api.operations.request({ action: 'check', id }))
      onChecked()
    } else if (workItemId)
      await track(() =>
        window.api.integrations.github.request({ action: 'retryPush', projectId, workItemId })
      )
  }
  return (
    <PushRow
      icon={<StateIcon size={18} />}
      // A failed retry is also saved as the reason of the receipt.
      reason={[...new Set([receipt.error, error])].filter(Boolean).join(' ')}
    >
      <Text size="sm" role="status" className="min-w-0 flex-1">
        {unknown ? 'Result unknown' : 'Saved on this computer, not pushed'}
      </Text>
      <Button
        size="compact-sm"
        className={`shrink-0 ${secondaryClass}`}
        disabled={busy}
        onClick={() => void act()}
      >
        {unknown ? 'Check GitHub' : 'Try again'}
      </Button>
    </PushRow>
  )
}

/** Shows how far the push of a Work Item is, or how the last one ended. */
export function PushProgress({
  push,
  onChecked
}: {
  push: GitHubPush | undefined
  onChecked: () => void
}): React.JSX.Element | null {
  if (push?.step)
    return (
      <PushRow icon={<Loader size={18} color="var(--color-foreground)" />}>
        <Text size="sm">{stepLabels[push.step]}</Text>
      </PushRow>
    )
  const receipt = push?.receipt
  if (!receipt) return null
  return receipt.state === 'confirmed' ? (
    <PushedReceipt receipt={receipt} />
  ) : (
    <OpenReceipt receipt={receipt} onChecked={onChecked} />
  )
}
