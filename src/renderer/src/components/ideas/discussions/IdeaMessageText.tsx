import { Tooltip } from '@mantine/core'
import { useContext, useState, type KeyboardEvent, type ReactNode } from 'react'
import { IdeaMessageContext, type IdeaMessage } from './ideaMessageContext'
import { messageAttributes, selectSentence } from './messageSelection'

const keyboardHint =
  'Press ← or → to select a sentence, Shift+arrow to change the selection and Tab to use it.'

/** The sentence that a key pressed on a message asks for. */
function sentenceDirection(event: KeyboardEvent<HTMLElement>): 'next' | 'previous' | null {
  if (event.target !== event.currentTarget) return null
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return null
  if (event.key === 'ArrowRight') return 'next'
  return event.key === 'ArrowLeft' ? 'previous' : null
}

/** The text of a message. In an Idea discussion its parts can be selected, also by keyboard. */
export function IdeaMessageText({
  message,
  label,
  children
}: {
  message?: IdeaMessage
  label: string
  children: ReactNode
}): React.JSX.Element {
  const actions = useContext(IdeaMessageContext)
  // The hint would cover the actions of the selected text.
  const [hinted, setHinted] = useState(true)
  if (!actions || !message) return <>{children}</>
  return (
    <Tooltip
      label={keyboardHint}
      disabled={!hinted}
      events={{ hover: false, focus: true, touch: false }}
      multiline
      maw={320}
      position="top-start"
    >
      <div
        {...messageAttributes(message)}
        role="group"
        aria-label={label}
        aria-description={keyboardHint}
        className="rounded-sm"
        tabIndex={0}
        onFocus={() => setHinted(true)}
        onKeyDown={(event) => {
          const direction = sentenceDirection(event)
          if (!direction) return
          event.preventDefault()
          setHinted(false)
          selectSentence(event.currentTarget, direction)
        }}
      >
        {children}
      </div>
    </Tooltip>
  )
}
