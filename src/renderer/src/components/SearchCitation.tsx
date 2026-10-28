import { Tooltip } from '@mantine/core'
import { GlobeIcon } from '@phosphor-icons/react'
import { useState } from 'react'

export function SearchCitation({
  href,
  title
}: {
  href: string
  title: string
}): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  const favicon = `${new URL(href).origin}/favicon.ico`
  return (
    <Tooltip
      label={title}
      multiline
      maw={320}
      events={{ hover: true, focus: true, touch: false }}
      classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
    >
      <a
        href={href}
        aria-label={title}
        rel="noreferrer"
        target="_blank"
        className="inline-flex max-w-40 items-center gap-1 rounded-full bg-background-secondary px-2 py-0.5 align-middle text-xs !text-foreground !no-underline hover:bg-foreground-secondary/20"
      >
        {failed ? (
          <GlobeIcon aria-hidden size={14} className="shrink-0" />
        ) : (
          <img
            src={favicon}
            alt=""
            aria-hidden
            className="size-3.5 shrink-0 rounded-sm object-contain"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
          />
        )}
        <span className="min-w-0 truncate">{title}</span>
      </a>
    </Tooltip>
  )
}
