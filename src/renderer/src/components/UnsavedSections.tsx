import { UnstyledButton } from '@mantine/core'
import { WarningCircleIcon } from '@phosphor-icons/react'
import { reveal } from './navigation/usePlaceTarget'
import type { SaveState } from './SaveStatus'

interface SavedSection {
  /** The element to show when the user chooses the section. */
  id: string
  title: string
  state: SaveState | null
}

/** Links to the sections that are not saved, and announces each one once to screen readers. */
export function UnsavedSections({ sections }: { sections: SavedSection[] }): React.JSX.Element {
  const unsaved = sections.flatMap(({ id, title, state }) =>
    state?.status === 'notSaved' ? [{ id, title, reason: state.reason }] : []
  )
  return (
    // Stays in the page while empty, because screen readers only announce changes inside it.
    <div
      role="status"
      aria-label="Unsaved sections"
      aria-atomic={false}
      className="min-w-0 text-sm"
    >
      {unsaved.length > 0 && (
        <span aria-hidden className="mr-2 !font-semibold text-danger">
          <WarningCircleIcon size={16} weight="fill" className="mr-1 inline align-text-bottom" />
          Not saved:
        </span>
      )}
      {unsaved.map(({ id, title, reason }) => (
        <span key={id} className="mr-3">
          <UnstyledButton
            className="!text-sm !text-foreground !underline"
            onClick={() => {
              const element = document.getElementById(id)
              if (element) reveal(element)
            }}
          >
            {title}
          </UnstyledButton>
          <span className="sr-only"> not saved. {reason}</span>
        </span>
      ))}
    </div>
  )
}
