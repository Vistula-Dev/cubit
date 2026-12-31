import { Text } from '@mantine/core'
import type { ConversationTurn, TurnEnd } from '../../../../shared/conversations'
import { OpenChangesLink } from './OpenChangesLink'

const endings: Partial<Record<TurnEnd, string>> = {
  quit: 'Stopped when you quit',
  restart: 'Continued after a restart',
  crash: 'Interrupted because Cubit ended unexpectedly'
}

function wasStopped({ status, endedBy }: ConversationTurn): boolean {
  return status === 'interrupted' || endedBy !== undefined
}

function FileChanges({ diff }: Pick<ConversationTurn, 'diff'>): React.JSX.Element {
  if (diff !== undefined)
    return <>{diff ? 'File changes made before stopping remain.' : 'No files changed.'}</>
  return (
    <>
      Files may have changed. <OpenChangesLink />
    </>
  )
}

/** How a Turn ended, as the line above its activity. */
export function TurnEndingLabel({
  turn,
  elapsedLabel
}: {
  turn: ConversationTurn
  elapsedLabel: string
}): React.JSX.Element {
  const ending = turn.endedBy && endings[turn.endedBy]
  return <>{ending ?? `${wasStopped(turn) ? 'Stopped after' : 'Worked for'} ${elapsedLabel}`}</>
}

/** Says what a Turn that did not finish did to the files. */
export function TurnEnding({ turn }: { turn: ConversationTurn }): React.JSX.Element | null {
  if (!wasStopped(turn)) return null
  return (
    <Text className="!text-foreground-secondary" size="sm">
      <FileChanges diff={turn.diff} />
    </Text>
  )
}
