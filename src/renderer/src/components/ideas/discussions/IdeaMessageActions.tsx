import {
  BookmarkSimpleIcon,
  CheckCircleIcon,
  LinkIcon,
  QuestionIcon,
  type Icon
} from '@phosphor-icons/react'
import { useContext } from 'react'
import { messageLink } from '../../../../../shared/messageLink'
import type { IdeaSource } from '../../../../../shared/ideas/ideas'
import { IconButton } from '../../IconButton'
import { IdeaMessageContext, type IdeaMessage, type RecordKind } from './ideaMessageContext'

const recordActions: { kind: RecordKind; label: string; icon: Icon }[] = [
  { kind: 'decision', label: 'Record decision', icon: CheckCircleIcon },
  { kind: 'finding', label: 'Save finding', icon: BookmarkSimpleIcon },
  { kind: 'question', label: 'Track question', icon: QuestionIcon }
]

export function RecordActions({
  disabled,
  onRecord
}: {
  disabled?: boolean
  onRecord: (kind: RecordKind) => void
}): React.JSX.Element {
  return (
    <>
      {recordActions.map(({ kind, label, icon: Icon }) => (
        <IconButton
          key={kind}
          label={label}
          icon={<Icon aria-hidden />}
          disabled={disabled}
          onClick={() => onRecord(kind)}
        />
      ))}
    </>
  )
}

/** Copies a link that opens the message when it is clicked in Cubit. */
export function CopyMessageLink({ source }: { source?: IdeaSource }): React.JSX.Element {
  return (
    <IconButton
      label="Copy link to message"
      icon={<LinkIcon aria-hidden />}
      disabled={!source}
      onClick={() => source && void navigator.clipboard.writeText(messageLink(source))}
    />
  )
}

/** What can be recorded in the Idea from a whole message, around its copy button. */
export function IdeaMessageActions({
  message,
  children
}: {
  message?: IdeaMessage
  children: React.ReactNode
}): React.JSX.Element {
  const actions = useContext(IdeaMessageContext)
  if (!actions || !message) return <>{children}</>
  const { record } = actions
  return (
    <>
      {record && message.recordable && (
        <RecordActions onRecord={(kind) => record(kind, { source: message.source })} />
      )}
      {children}
      <CopyMessageLink source={message.source} />
    </>
  )
}
