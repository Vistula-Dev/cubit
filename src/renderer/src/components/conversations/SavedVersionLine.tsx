import { Button, Group, Text } from '@mantine/core'
import { FloppyDiskIcon } from '@phosphor-icons/react'
import type { GoBackTarget } from '../../../../shared/conversations'
import type { SavedVersion } from '../../../../shared/workItems/savedVersions'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import type { GoBackControls } from './useGoBack'

/** Opens the dialog that goes back, or says beside the button why it cannot. */
export function GoBackButton({
  label,
  accessibleLabel = label,
  target,
  controls: { blocked, opening, open }
}: {
  label: string
  accessibleLabel?: string
  target: GoBackTarget
  controls: GoBackControls
}): React.JSX.Element {
  return (
    <>
      <Button
        aria-label={accessibleLabel}
        className="!text-foreground disabled:!bg-transparent disabled:!opacity-50"
        disabled={blocked !== null || opening}
        onClick={() => open(target)}
        size="compact-xs"
        variant="subtle"
      >
        {label}
      </Button>
      {blocked && (
        <Text size="xs" className="!text-foreground-secondary">
          {blocked}
        </Text>
      )}
    </>
  )
}

/** One saved version at the Turn whose files it holds. */
export function SavedVersionLine({
  version: { number, savedAt, restores },
  controls
}: {
  version: SavedVersion
  /** Missing where the messages of the version are not active. */
  controls?: GoBackControls
}): React.JSX.Element {
  return (
    <Group gap="xs" data-saved-version={number}>
      <FloppyDiskIcon aria-hidden size={14} className="shrink-0 text-foreground-secondary" />
      <Text size="xs" className="!text-foreground-secondary">
        Version {number}, saved {formatMessageTimestamp(savedAt)}
        {restores !== undefined && `, restores version ${restores}`}
      </Text>
      {controls && (
        <GoBackButton
          label="Go back…"
          accessibleLabel={`Go back to version ${number}…`}
          target={{ version: number }}
          controls={controls}
        />
      )}
    </Group>
  )
}
