import { Group, Stack, Text } from '@mantine/core'
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react'
import { Fragment, memo, useState } from 'react'
import type { Conversation, ConversationEarlierAttempt } from '../../../../shared/conversations'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { GoBackButton, SavedVersionLine } from './SavedVersionLine'
import { TurnView } from './TurnView'
import type { GoBackControls } from './useGoBack'

export interface EarlierAttemptProps {
  attempt: ConversationEarlierAttempt
  nestedByAnchor?: ReadonlyMap<string | null, readonly ConversationEarlierAttempt[]>
  conversationId: string
  purpose?: Conversation['purpose']
  hasWorkItem: boolean
  goBack: GoBackControls
  onOpenDiff: (diff: string, file?: string) => void
  onOpenAttachment?: (turnId: string, index: number, name: string) => void
}

function EarlierAttemptSummary({
  turnCount,
  createdAt
}: {
  turnCount: number
  createdAt: string
}): React.JSX.Element {
  return (
    <summary className="cursor-pointer select-none text-sm text-foreground-secondary">
      <Group component="span" gap="xs" wrap="nowrap" className="!inline-flex align-middle">
        <ArrowCounterClockwiseIcon aria-hidden size={14} className="shrink-0" />
        <Text span fw={500} size="sm" className="!text-foreground">
          Earlier attempt
        </Text>
        <Text span size="xs" className="!text-foreground-secondary">
          {turnCount} {turnCount === 1 ? 'turn' : 'turns'} · {formatMessageTimestamp(createdAt)}
        </Text>
      </Group>
    </summary>
  )
}

function EarlierAttemptTurns({
  attempt,
  nestedByAnchor,
  conversationId,
  purpose,
  hasWorkItem,
  goBack,
  onOpenDiff,
  onOpenAttachment
}: EarlierAttemptProps): React.JSX.Element {
  return (
    <Stack gap="md" mt="md">
      {attempt.turns.map((turn) => (
        <Fragment key={turn.id}>
          <div data-earlier-turn-id={turn.id} className="completed-turn">
            <TurnView
              readOnly
              purpose={purpose}
              hasWorkItem={hasWorkItem}
              conversationId={conversationId}
              streamRevision={0}
              onOpenDiff={onOpenDiff}
              onOpenAttachment={onOpenAttachment}
              turn={turn}
            />
          </div>
          {goBack.versionsByTurn.get(turn.id)?.map((version) => (
            <SavedVersionLine key={version.number} version={version} />
          ))}
          {(nestedByAnchor?.get(turn.id) ?? []).map((nested) => (
            <EarlierAttempt
              key={nested.id}
              attempt={nested}
              nestedByAnchor={nestedByAnchor}
              conversationId={conversationId}
              purpose={purpose}
              hasWorkItem={hasWorkItem}
              goBack={goBack}
              onOpenDiff={onOpenDiff}
              onOpenAttachment={onOpenAttachment}
            />
          ))}
        </Fragment>
      ))}
    </Stack>
  )
}

/** Closed read-only section holding Turns cut off when the Conversation was rewound. */
export const EarlierAttempt = memo(function EarlierAttempt(
  props: EarlierAttemptProps
): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  return (
    <details
      data-earlier-attempt-id={props.attempt.id}
      className="rounded-lg border border-foreground-secondary/30 bg-background-secondary/40 px-3 py-2"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <EarlierAttemptSummary
        turnCount={props.attempt.turns.length}
        createdAt={props.attempt.createdAt}
      />
      {expanded && <EarlierAttemptTurns {...props} />}
      {expanded && props.attempt.version !== undefined && (
        <Group gap="xs" mt="md">
          <GoBackButton
            label={`Return to version ${props.attempt.version}…`}
            target={{ attemptId: props.attempt.id }}
            controls={props.goBack}
          />
        </Group>
      )}
    </details>
  )
})
