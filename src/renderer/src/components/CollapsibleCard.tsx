import { Stack } from '@mantine/core'
import { CaretDownIcon } from '@phosphor-icons/react'
import { useState, type ReactNode, type RefObject } from 'react'

interface CollapsibleCardProps {
  title: string
  children: ReactNode
  defaultOpen?: boolean
  summaryRef?: RefObject<HTMLElement | null>
}

export function CollapsibleCard({
  title,
  children,
  defaultOpen = false,
  summaryRef
}: CollapsibleCardProps): React.JSX.Element {
  const [mounted, setMounted] = useState(defaultOpen)
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded border border-foreground-secondary/40 p-3"
    >
      <details
        className="group"
        open={defaultOpen || undefined}
        onToggle={(event) => {
          if (event.currentTarget.open) setMounted(true)
        }}
      >
        <summary
          ref={summaryRef}
          className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden"
        >
          {title}
          <CaretDownIcon
            aria-hidden
            size={16}
            className="shrink-0 transition-transform group-open:rotate-180"
          />
        </summary>
        {mounted && (
          <Stack gap="md" mt="md">
            {children}
          </Stack>
        )}
      </details>
    </section>
  )
}
