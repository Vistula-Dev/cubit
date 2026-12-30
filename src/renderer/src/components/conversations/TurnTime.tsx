import { Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import { isConversationTurnActive, type Conversation } from '../../../../shared/conversations'
import { elapsedWork, previousTurnWork, type TurnTiming } from '../../../../shared/turnTiming'

function duration(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  if (minutes >= 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
  if (minutes) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  return `${seconds} second${seconds === 1 ? '' : 's'}`
}

interface TurnTimeProps {
  timing: TurnTiming
  waiting?: boolean
  total?: { previousMs: number; count: number }
}

export function TurnTime({ timing, waiting, total }: TurnTimeProps): React.JSX.Element {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (timing.runningSince === null) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = (): void => {
      timer = setTimeout(
        () => {
          setNow(Date.now())
          schedule()
        },
        1000 - (elapsedWork(timing) % 1000)
      )
    }
    schedule()
    return () => clearTimeout(timer)
  }, [timing])
  const elapsed = elapsedWork(timing, now)
  return (
    <Text size="sm" className="!text-foreground-secondary" aria-live="off">
      {waiting && 'Waiting for you · '}
      {total ? 'This Turn' : 'Elapsed'} {duration(elapsed)}
      {total && (
        <span className="block">
          Total {duration(total.previousMs + elapsed)} in {total.count}{' '}
          {total.count === 1 ? 'Turn' : 'Turns'}
        </span>
      )}
    </Text>
  )
}

export function ConversationTime({
  conversation
}: {
  conversation: Conversation
}): React.JSX.Element | null {
  const run = conversation.reviewRun ?? conversation.implementationRun
  const turns = run
    ? conversation.turns.filter((turn) => turn.runId === run.id)
    : conversation.turns
  const turn = turns.at(-1)
  if (!turn?.timing || (!run && !isConversationTurnActive(turn))) return null
  const previousMs = run ? previousTurnWork(turns) : 0
  return (
    <TurnTime
      timing={turn.timing}
      waiting={isConversationTurnActive(turn) && turn.timing.runningSince === null}
      total={run ? { previousMs, count: turns.length } : undefined}
    />
  )
}
