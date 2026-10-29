import { Autocomplete, type OptionsFilter } from '@mantine/core'
import { useState } from 'react'
import { builtInFonts } from '../utils/fonts'
import { useSystemFonts } from '../utils/useSystemFonts'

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
  const filter: OptionsFilter = ({ options, search }) => {
    const query = filtering ? search.toLowerCase().trim() : ''
    return options
      .filter((option) => 'group' in option)
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => item.label.toLowerCase().includes(query))
      }))
  }
  return (
    <Autocomplete
      id={id}
      aria-label={label}
      data={[
        { group: 'Built-in fonts', items: builtInFonts },
        { group: 'System fonts', items: fonts }
      ]}
      filter={filter}
      renderOption={({ option }) => (
        <span style={{ fontFamily: JSON.stringify(option.value) }}>{option.value}</span>
      )}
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
