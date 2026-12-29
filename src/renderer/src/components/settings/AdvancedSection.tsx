import { Box, Button, Group, Stack, Text } from '@mantine/core'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useState, type ComponentProps } from 'react'
import { replyError } from '../../../../shared/actionReply'
import { useSettings } from '../workbench/useSettings'
import { FileTypeIcon } from '../FileViewerRow'
import { DeleteConfirmationControl } from '../DeleteConfirmationControl'
import { SettingsJson } from './SettingsJson'
function ResetSavedData(): React.JSX.Element {
  const { request } = useSettings()
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const reset = async (): Promise<void> => {
    setResetting(true)
    setError(null)
    return await (async () => {
      const reply = await request({ action: 'resetAll' })
      setError(replyError(reply))
    })().finally(() => {
      setResetting(false)
    })
  }
  return (
    <Box component="fieldset" disabled={resetting} className="m-0 border-0 p-0">
      <DeleteConfirmationControl
        label="Reset all saved data"
        confirmLabel="Delete data and restart"
        confirmationText="Are you sure? This permanently deletes all projects, Work Items, conversations, attachments, settings, saved credentials, and window layouts. Active conversations and terminals will stop, and Cubit will restart. Repository files and worktrees are preserved."
        onDelete={() => void reset()}
      />
      {error && <Text role="alert">{error}</Text>}
    </Box>
  )
}

export function AdvancedSection(props: ComponentProps<typeof SettingsJson>): React.JSX.Element {
  const { reply, request } = useSettings()
  return (
    <Stack>
      <Group justify="space-between">
        <Group gap="xs" wrap="nowrap" className="min-w-0 text-foreground-secondary">
          <FileTypeIcon name={reply.path} />
          <Text size="xs" className="break-all text-foreground-secondary">
            {reply.path}
          </Text>
        </Group>
        <Button
          variant="subtle"
          size="xs"
          className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary hover:!text-foreground"
          rightSection={<ArrowSquareOutIcon size={14} aria-hidden />}
          onClick={() => void request({ action: 'openFile' })}
        >
          Open Settings JSON
        </Button>
      </Group>

      <SettingsJson {...props} />
      <ResetSavedData />
    </Stack>
  )
}
