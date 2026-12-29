import { CaretDownIcon } from '@phosphor-icons/react'
import { Button, Menu, Stack, Text } from '@mantine/core'

export { ChangeRequestDialog } from './ChangeRequestDialog'

interface ReviewOptionsProps {
  disabled: boolean
  canRequestChanges: boolean
  onRetry: () => void
}

export function ReviewOptions({
  disabled,
  canRequestChanges,
  onRetry
}: ReviewOptionsProps): React.JSX.Element {
  return (
    <Menu position="top-start">
      <Menu.Target>
        <Button
          radius="xl"
          className="!bg-background-secondary !px-3 !text-sm !text-foreground disabled:!opacity-50"
          disabled={disabled}
          rightSection={<CaretDownIcon aria-hidden size={14} />}
        >
          Review options
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary">
        <Menu.Item className="!text-foreground hover:!bg-foreground/10" onClick={onRetry}>
          Re-run review
        </Menu.Item>
        {!canRequestChanges && (
          <Menu.Item disabled className="!text-foreground-secondary">
            <Stack gap={2}>
              <Text size="sm" className="!text-foreground-secondary">
                Request changes…
              </Text>
              <Text size="xs" className="!text-foreground-secondary">
                Reviewer found no required changes
              </Text>
            </Stack>
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}
