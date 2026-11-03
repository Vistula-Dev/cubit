import { Stack } from '@mantine/core'
import { CaretDownIcon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

interface CollapsibleCardProps {
  title: string
  children: ReactNode
}

export function CollapsibleCard({ title, children }: CollapsibleCardProps): React.JSX.Element {
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded border border-foreground-secondary/40 p-3"
    >
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
          {title}
          <CaretDownIcon
            aria-hidden
            size={16}
            className="shrink-0 transition-transform group-open:rotate-180"
          />
        </summary>
        <Stack gap="md" mt="md">
          {children}
        </Stack>
      </details>
    </section>
  )
}
