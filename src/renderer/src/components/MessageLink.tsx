import type { ReactNode } from 'react'
import type { IdeaSource } from '../../../shared/ideas/ideas'
import { useOpenPlace } from './navigation/placeContext'

/** A link that opens a message in this window. */
export function MessageLink({
  href,
  source,
  children
}: {
  href: string
  source: IdeaSource
  children: ReactNode
}): React.JSX.Element {
  const openPlace = useOpenPlace()
  return (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault()
        void openPlace({ kind: 'message', ...source })
      }}
    >
      {children}
    </a>
  )
}
