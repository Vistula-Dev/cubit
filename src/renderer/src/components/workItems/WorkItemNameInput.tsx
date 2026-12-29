import { Textarea } from '@mantine/core'
import type { FocusEventHandler } from 'react'

interface WorkItemNameInputProps {
  error?: string
  onBlur?: FocusEventHandler<HTMLElement>
  onChange: (name: string) => void
  placeholder?: string
  required?: boolean
  value: string
}

export function WorkItemNameInput({
  onChange,
  placeholder = 'Work item name',
  ...props
}: WorkItemNameInputProps): React.JSX.Element {
  return (
    <Textarea
      {...props}
      aria-label="Name"
      autosize
      minRows={1}
      placeholder={placeholder}
      onChange={(event) => onChange(event.currentTarget.value)}
      styles={{
        input: {
          fontSize: '2.25rem',
          fontWeight: 700,
          lineHeight: 1.2,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          padding: 0
        }
      }}
      className="[&_textarea]:!text-foreground [&_textarea::placeholder]:!text-foreground-secondary [&_textarea:focus]:!border-foreground-secondary"
    />
  )
}
