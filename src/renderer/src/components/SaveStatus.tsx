import { UnstyledButton } from '@mantine/core'
import { CheckIcon, CircleNotchIcon, WarningCircleIcon } from '@phosphor-icons/react'

/** Whether what a section shows is saved. */
export type SaveState =
  | { status: 'saved' }
  | { status: 'saving' }
  | {
      status: 'notSaved'
      reason: string
      /** The user has to correct the input, so trying again would not help. */
      invalidInput: boolean
    }

interface SaveStatusProps {
  /** Null shows nothing, for edits that no save was tried for yet. */
  state: SaveState | null
  /** What a saved change affects. */
  effect?: string
  /** Identifies the reason, for the `aria-describedby` of an invalid field. */
  reasonId?: string
  onRetry?: () => void
}

/** Keeps its size in every state, so that the field below does not jump when typing starts. */
function QuietStatus({
  saving,
  editing,
  effect
}: {
  saving: boolean
  editing: boolean
  effect?: string
}): React.JSX.Element {
  const Icon = saving ? CircleNotchIcon : CheckIcon
  return (
    <span className={`text-xs text-foreground-secondary ${editing ? 'invisible' : ''}`}>
      <Icon aria-hidden size={14} className="mr-1 inline align-text-bottom" />
      <span className="!font-normal">{saving ? 'Saving…' : 'Saved'}</span>
      {effect && <span className={`!font-normal ${saving ? 'invisible' : ''}`}> · {effect}</span>}
    </span>
  )
}

/**
 * The save state of a section, for the place beside its title. It is silent for screen readers,
 * because a collapsed card hides it. `UnsavedSections` announces the change to Not saved.
 */
export function SaveStatus({
  state,
  effect,
  reasonId,
  onRetry
}: SaveStatusProps): React.JSX.Element {
  if (state?.status !== 'notSaved')
    return <QuietStatus saving={state?.status === 'saving'} editing={!state} effect={effect} />
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 text-xs">
      <span className="inline-flex items-center gap-1 !font-semibold text-danger">
        <WarningCircleIcon aria-hidden size={16} weight="fill" className="shrink-0" />
        Not saved
      </span>
      <span id={reasonId} className="min-w-0 break-words !font-normal text-foreground">
        {state.reason}
      </span>
      {onRetry && !state.invalidInput && (
        <UnstyledButton
          className="!text-xs !font-semibold !text-foreground !underline"
          // The focused field would otherwise save on blur, and the click would save again.
          onMouseDown={(event) => event.preventDefault()}
          onClick={onRetry}
        >
          Try again
        </UnstyledButton>
      )}
    </span>
  )
}
