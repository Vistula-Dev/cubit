import { Text } from '@mantine/core'
import type { WorkbenchTab } from '../../models/workbenchTabs'
import { GlobalNotice, NoticeAction } from '../GlobalNoticeStack'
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
  transfer: { copy, error, toMain },
  subject,
  onEnd,
  onRetry
}: TransferNoticeProps): React.JSX.Element {
  const destination = toMain ? 'the main window' : 'a new window'
  return (
    <GlobalNotice
      variant={error ? 'error' : 'info'}
      onDismiss={error ? onEnd : undefined}
      actions={
        <NoticeAction onClick={error ? onRetry : onEnd}>{error ? 'Retry' : 'Cancel'}</NoticeAction>
      }
    >
      <Text size="sm">
        {error
          ? `Could not ${copy ? 'copy' : 'move'} ${subject} to ${destination}. ${error}`
          : `${copy ? 'Copying' : 'Moving'} ${subject} to ${destination}`}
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
