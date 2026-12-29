import { Anchor, Button, Group, Stack, Text } from '@mantine/core'
import {
  CheckCircleIcon,
  FloppyDiskIcon,
  PaperPlaneTiltIcon,
  QuestionIcon,
  XCircleIcon,
  type Icon
} from '@phosphor-icons/react'
import { useState } from 'react'
import type {
  OperationReceipt as Receipt,
  OperationState
} from '../../../../shared/operationReceipt'
import { secondaryClass } from '../controlClasses'

const stateDisplay: Record<OperationState, { label: string; StateIcon: Icon }> = {
  saved: { label: 'Saved on this computer', StateIcon: FloppyDiskIcon },
  requested: { label: 'Sending', StateIcon: PaperPlaneTiltIcon },
  confirmed: { label: 'Confirmed', StateIcon: CheckCircleIcon },
  failed: { label: 'Failed', StateIcon: XCircleIcon },
  unknown: { label: 'Outcome unknown', StateIcon: QuestionIcon }
}

interface OperationReceiptProps {
  receipt: Receipt
  onCheck: () => Promise<void>
  onRetry: () => Promise<void>
}

function ReceiptAction({
  label,
  onAction
}: {
  label: string
  onAction: () => Promise<void>
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  return (
    <Button
      size="compact-sm"
      className={secondaryClass}
      disabled={pending}
      onClick={() => {
        setPending(true)
        void onAction().finally(() => setPending(false))
      }}
    >
      {label}
    </Button>
  )
}

/** Shows how far a write to a remote service got. An unknown outcome must be checked first. */
export function OperationReceipt({
  receipt: { state, destination, error, remote },
  onCheck,
  onRetry
}: OperationReceiptProps): React.JSX.Element {
  const { label, StateIcon } = stateDisplay[state]
  return (
    <Stack gap={4}>
      <Group gap="xs">
        <StateIcon size={18} className="shrink-0" aria-hidden />
        <Text size="sm" role="status">
          {label}
        </Text>
        <Text size="sm" className="!text-foreground-secondary">
          {destination}
        </Text>
        {remote && (
          <Anchor
            href={remote.url}
            target="_blank"
            rel="noreferrer"
            size="sm"
            className="!text-foreground"
          >
            {remote.label}
          </Anchor>
        )}
        {state === 'unknown' && <ReceiptAction key="check" label="Check" onAction={onCheck} />}
        {(state === 'saved' || state === 'failed') && (
          <ReceiptAction key="retry" label="Try again" onAction={onRetry} />
        )}
      </Group>
      {error && (
        <Text size="xs" className="!text-foreground-secondary">
          {error}
        </Text>
      )}
    </Stack>
  )
}
