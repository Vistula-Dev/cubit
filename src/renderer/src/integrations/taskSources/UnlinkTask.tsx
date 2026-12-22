import { useTaskSource } from './TaskSourceContext'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { LinkBreakIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { useTabActive } from '../../components/workbench/tabContext'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import { IconButton } from '../../components/IconButton'
import type { TaskSourceControls } from './useTaskSourceControls'

interface UnlinkProps {
  workItemId: string
  controls: TaskSourceControls
  disabled: boolean
}

function UnlinkConfirmation({
  workItemId,
  controls,
  onClose
}: Omit<UnlinkProps, 'disabled'> & { onClose: () => void }): React.JSX.Element {
  return (
    <Stack gap="sm">
      <Text>
        Preserve local work and disconnect this task? The remote task will remain in its tracker.
      </Text>
      <Group>
        <Button
          className={buttonClass}
          disabled={controls.busy}
          onClick={() =>
            void controls.run({ action: 'unlink', workItemId }).then((reply) => {
              if (reply.ok) onClose()
            })
          }
        >
          Confirm unlink
        </Button>
        <Button className={secondaryClass} disabled={controls.busy} onClick={() => onClose()}>
          Cancel
        </Button>
      </Group>
      {controls.error && <Text role="alert">{controls.error}</Text>}
    </Stack>
  )
}

export function UnlinkTask({ workItemId, controls, disabled }: UnlinkProps): React.JSX.Element {
  const unlinkLabel = `Unlink ${useTaskSource().taskLabel}`
  const [opened, setOpened] = useState(false)
  const active = useTabActive()
  return (
    <>
      <IconButton
        label={unlinkLabel}
        icon={<LinkBreakIcon size={18} />}
        className={secondaryClass}
        disabled={disabled}
        onClick={() => setOpened(true)}
      />
      <Modal
        opened={opened && active}
        title={unlinkLabel}
        centered
        onClose={() => {
          if (!controls.busy) setOpened(false)
        }}
        closeOnEscape={!controls.busy}
        closeOnClickOutside={!controls.busy}
        withCloseButton={!controls.busy}
      >
        <UnlinkConfirmation
          workItemId={workItemId}
          controls={controls}
          onClose={() => setOpened(false)}
        />
      </Modal>
    </>
  )
}
