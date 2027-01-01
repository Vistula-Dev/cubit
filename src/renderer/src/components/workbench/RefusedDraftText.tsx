import { Alert, Button, Group, Text } from '@mantine/core'
import { useSyncExternalStore } from 'react'
import { secondaryClass } from '../controlClasses'
import type { SharedDraft } from './SharedDraft'

function plainText(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.innerText.trim()
}

/** Offers the text of a field that was refused because another window changed the field first. */
export function RefusedDraftText({
  draft,
  field,
  label,
  saved,
  rich = false
}: {
  draft: SharedDraft
  field: string
  /** How the notice names the field. */
  label: string
  saved: string
  /** Whether the text is HTML. */
  rich?: boolean
}): React.JSX.Element | null {
  const text = useSyncExternalStore(draft.subscribe, () => draft.refusedValue(field))
  if (text === undefined) return null
  return (
    <Alert
      role="alert"
      title={`Another window changed the ${label} first`}
      classNames={{
        root: '!bg-background-secondary',
        title: '!text-foreground',
        message: '!text-foreground'
      }}
    >
      <Text size="sm" className="max-h-40 overflow-auto whitespace-pre-wrap">
        {rich ? plainText(text) : text}
      </Text>
      <Group gap="xs" mt="xs">
        <Button
          size="xs"
          className={secondaryClass}
          onClick={() => {
            draft.setValue(field, text, saved)
            draft.dismissRefused(field)
          }}
        >
          Use my text
        </Button>
        <Button size="xs" className={secondaryClass} onClick={() => draft.dismissRefused(field)}>
          Discard my text
        </Button>
      </Group>
    </Alert>
  )
}
