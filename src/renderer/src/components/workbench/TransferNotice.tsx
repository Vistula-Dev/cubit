import { Button, Text } from '@mantine/core'
import type { WorkbenchTab } from '../../models/workbenchTabs'
import { GlobalNotice } from '../GlobalNoticeStack'
import type { TabTransfer } from './useTabDetach'
import type { WorkbenchTabs } from './useWorkbenchTabs'

interface TransferNoticeProps {
  transfer: TabTransfer
  /** What moves, such as a tab's title or the number of tabs. */
  subject: string
  onEnd: () => void
  onRetry: () => void
}

function TransferNotice({
  transfer: { copy, error },
  subject,
  onEnd,
  onRetry
}: TransferNoticeProps): React.JSX.Element {
  return (
    <GlobalNotice
      variant={error ? 'error' : 'info'}
      onDismiss={error ? onEnd : undefined}
      actions={
        <Button
          size="compact-sm"
          className="!bg-background !text-foreground hover:!bg-foreground-secondary/20"
          onClick={error ? onRetry : onEnd}
        >
          {error ? 'Retry' : 'Cancel'}
        </Button>
      }
    >
      <Text size="sm">
        {error
          ? `Could not ${copy ? 'copy' : 'move'} ${subject} to a new window. ${error}`
          : `${copy ? 'Copying' : 'Moving'} ${subject} to a new window`}
      </Text>
    </GlobalNotice>
  )
}

export function TransferNotices({
  tabs,
  title
}: {
  tabs: Pick<WorkbenchTabs, 'session' | 'transfers' | 'endTransfer' | 'retryTransfer'>
  title: (tab: WorkbenchTab) => string
}): React.JSX.Element {
  const subject = ({ ids }: TabTransfer): string => {
    const tab = ids.length === 1 && tabs.session.tabs.find(({ id }) => id === ids[0])
    return tab ? title(tab) : ids.length === 1 ? '1 tab' : `${ids.length} tabs`
  }
  return (
    <>
      {tabs.transfers.map((transfer) => (
        <TransferNotice
          key={transfer.id}
          transfer={transfer}
          subject={subject(transfer)}
          onEnd={() => tabs.endTransfer(transfer)}
          onRetry={() => tabs.retryTransfer(transfer)}
        />
      ))}
    </>
  )
}
