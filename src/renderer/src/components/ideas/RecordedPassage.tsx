import type { ReactNode } from 'react'

export function Quote({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <blockquote className="m-0 border-l-2 border-foreground-secondary/40 pl-2 text-xs text-foreground-secondary whitespace-pre-wrap break-words">
      {children}
    </blockquote>
  )
}

/** The words that a record was made from, shown if the record says something else. */
export function RecordedPassage({
  passage,
  text
}: {
  passage?: string
  text: string
}): React.JSX.Element | null {
  return passage && passage !== text ? <Quote>{passage}</Quote> : null
}
