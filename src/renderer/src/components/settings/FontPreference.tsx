import { Autocomplete } from '@mantine/core'
import { useState } from 'react'
import { fontOptions, fontOptionLimit } from './fonts'
import { useSystemFonts } from './useSystemFonts'

interface FontPreferenceProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
}

export function FontPreference({
  id,
  label,
  value,
  onChange
}: FontPreferenceProps): React.JSX.Element {
  const fonts = useSystemFonts()
  const [filtering, setFiltering] = useState(false)
  return (
    <Autocomplete
      id={id}
      aria-label={label}
      data={fontOptions(fonts, filtering ? value : '')}
      filter={({ options }) => options}
      limit={fontOptionLimit}
      value={value}
      onFocus={() => setFiltering(false)}
      onClick={() => setFiltering(false)}
      onChange={(text) => {
        setFiltering(true)
        onChange(text)
      }}
      classNames={{
        input: '!border-foreground-secondary/30 !bg-background-secondary !text-foreground',
        dropdown: '!border-foreground-secondary/30 !bg-background !text-foreground',
        option:
          'data-[combobox-selected]:!bg-background-secondary data-[combobox-selected]:!text-foreground',
        groupLabel: '!text-foreground-secondary'
      }}
    />
  )
}
