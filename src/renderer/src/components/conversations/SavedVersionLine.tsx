import { Button, Group, Text } from '@mantine/core'
import { ArrowCounterClockwiseIcon, FloppyDiskIcon } from '@phosphor-icons/react'
import type { GoBackTarget } from '../../../../shared/conversations'
import type { SavedVersion } from '../../../../shared/workItems/savedVersions'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { IconButton } from '../IconButton'
import type { GoBackControls } from './useGoBack'

function BlockedReasonText({ reason }: { reason: string | null }): React.JSX.Element | null {
  if (!reason) return null
  return (
    <Text size="xs" className="!text-foreground-secondary">
      {reason}
    </Text>
  )
}

/** Opens the dialog that goes back, or says beside the button why it cannot. */
export function GoBackButton({
  label,
  target,
  controls: { blocked, opening, open }
}: {
  label: string
  target: GoBackTarget
  controls: GoBackControls
}): React.JSX.Element {
  return (
    <>
      <Button
        className="!text-foreground disabled:!bg-transparent disabled:!opacity-50"
        disabled={blocked !== null || opening}
        onClick={() => open(target)}
        size="compact-xs"
        variant="subtle"
      >
        {label}
      </Button>
      <BlockedReasonText reason={blocked} />
    </>
  )
}

/** One saved version of the Turn whose files it holds. */
export function SavedVersionLine({
  version: { number, savedAt, restores },
  controls
}: {
  version: SavedVersion
  /** Missing where the messages of the version are not active. */
  controls?: GoBackControls
}): React.JSX.Element {
  return (
    <Group gap="xs" justify="flex-end" data-saved-version={number}>
      <FloppyDiskIcon aria-hidden size={14} className="shrink-0 text-foreground-secondary" />
      <Text size="xs" className="!text-foreground-secondary">
        Version {number}, saved {formatMessageTimestamp(savedAt)}
        {restores !== undefined && `, restores version ${restores}`}
      </Text>
      {controls && (
        <>
          <BlockedReasonText reason={controls.blocked} />
          <IconButton
            label={`Go back to version ${number}…`}
            icon={<ArrowCounterClockwiseIcon />}
            className="!text-foreground hover:!bg-foreground/10 disabled:!bg-transparent disabled:!opacity-50"
            disabled={controls.blocked !== null || controls.opening}
            onClick={() => controls.open({ version: number })}
            size="sm"
          />
        </>
      )}
    </Group>
  )
}
