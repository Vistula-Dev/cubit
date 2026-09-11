import {
  ActionIcon,
  ColorPicker,
  ColorSwatch,
  Group,
  Popover,
  Stack,
  TextInput
} from '@mantine/core'
import { useEyeDropper } from '@mantine/hooks'
import { EyedropperIcon } from '@phosphor-icons/react'
import { getProjectColorSwatches } from '@renderer/utils/getProjectColorSwatches'
import { useState } from 'react'

interface ProjectColorInputProps {
  color: string
  onChange: (color: string) => void
}

export function ProjectColorInput({ color, onChange }: ProjectColorInputProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const { open, supported } = useEyeDropper()
  const swatches = getProjectColorSwatches()

  const pickColor = (): void => {
    open()
      .then((result) => result && onChange(result.sRGBHex))
      .catch(() => {})
  }

  return (
    <Popover onChange={setOpened} opened={opened} position="bottom-end" shadow="md">
      <Popover.Target>
        <ColorSwatch
          aria-label="Project color"
          className="cursor-pointer"
          color={color}
          component="button"
          onClick={() => setOpened((current) => !current)}
          size={36}
          type="button"
        />
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <ColorPicker onChange={onChange} swatches={swatches} value={color} />
          <Group gap="xs" wrap="nowrap">
            <TextInput className="flex-1" readOnly value={color} />
            <ActionIcon
              aria-label="Pick a color from the screen"
              disabled={!supported}
              onClick={pickColor}
              style={{ color: 'var(--color-foreground)' }}
              variant="default"
            >
              <EyedropperIcon size={18} />
            </ActionIcon>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}
