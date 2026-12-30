import { Button, Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, GitBranchIcon } from '@phosphor-icons/react'
import { newChanges } from '../../../../../shared/workItems/changeSet'
import type { ConversationReply } from '../../../../../shared/conversations'
import { secondaryClass } from '../../controlClasses'

export type ImplementationStatus = Omit<
  Extract<ConversationReply<'implementationStatus'>, { ok: true }>,
  'ok'
>

interface ChangeStatusLineProps {
  /** Null while the first answer is awaited. */
  changes: ImplementationStatus | null
  active: boolean
  busy: boolean
  onCheckAgain: () => void
  onSwitchBack: () => void
}

function describe(changes: ImplementationStatus | null, active: boolean): string {
  if (active || changes?.status.state === 'working') return 'Agent is working'
  if (!changes) return 'Checking changes'
  const { status, changeSet } = changes
  if (status.state === 'unavailable') return `Changes unavailable: ${status.reason}`
  if (status.state === 'none') return 'No new changes'
  const count = changeSet ? newChanges(changeSet).length : 0
  return `${count} ${count === 1 ? 'file' : 'files'} ready to accept`
}

function RecoveryButtons({
  switchTo,
  busy,
  onCheckAgain,
  onSwitchBack
}: Pick<ChangeStatusLineProps, 'busy' | 'onCheckAgain' | 'onSwitchBack'> & {
  /** The recorded branch, if switching back to it is possible now. */
  switchTo: string | null
}): React.JSX.Element {
  return (
    <Group gap="xs" justify="center">
      {switchTo && (
        <Button
          size="xs"
          radius="xl"
          className={secondaryClass}
          leftSection={<GitBranchIcon aria-hidden size={14} />}
          disabled={busy}
          onClick={onSwitchBack}
        >
          Switch back to {switchTo}
        </Button>
      )}
      <Button
        size="xs"
        radius="xl"
        className={secondaryClass}
        leftSection={<ArrowClockwiseIcon aria-hidden size={14} />}
        disabled={busy}
        onClick={onCheckAgain}
      >
        Check again
      </Button>
    </Group>
  )
}

/** Says whether there is something to accept, or why accepting is not possible. */
export function ChangeStatusLine({
  changes,
  active,
  ...recovery
}: ChangeStatusLineProps): React.JSX.Element {
  const status = changes?.status
  const unavailable = !active && status?.state === 'unavailable' ? status : null
  const blocker = unavailable?.otherBranch?.blocker
  return (
    <Stack align="center" gap="xs">
      {/* Always present, so that screen readers announce each new text once. */}
      <Text
        role="status"
        size="sm"
        className={`text-center break-words ${unavailable ? '!text-danger' : '!text-foreground-secondary'}`}
      >
        {describe(changes, active)}
        {blocker && ` ${blocker}`}
      </Text>
      {unavailable && (
        <RecoveryButtons
          {...recovery}
          switchTo={unavailable.otherBranch && !blocker ? unavailable.otherBranch.recorded : null}
        />
      )}
    </Stack>
  )
}
