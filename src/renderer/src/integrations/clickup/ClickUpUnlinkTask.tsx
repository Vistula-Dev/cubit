import { useTaskSource } from '../TaskSourceContext'
import { ActionIcon, Button, Group, Modal, Stack, Text, Tooltip } from '@mantine/core'
import { LinkBreakIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { useTabActive } from '../../components/tabContext'
import { buttonClass, secondaryClass, type useClickUp } from './useClickUp'

interface UnlinkProps {
  workItemId: string
  controls: ReturnType<typeof useClickUp>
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

export function ClickUpUnlinkTask({
  workItemId,
  controls,
  disabled
}: UnlinkProps): React.JSX.Element {
  const { vendor } = useTaskSource()
  const unlinkLabel = vendor === 'github' ? 'Unlink GitHub Issue' : 'Unlink ClickUp task'
  const [opened, setOpened] = useState(false)
  const active = useTabActive()
  return (
    <>
      <Tooltip
        label={unlinkLabel}
        classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
      >
        <ActionIcon
          aria-label={unlinkLabel}
          className={secondaryClass}
          disabled={disabled}
          onClick={() => setOpened(true)}
        >
          <LinkBreakIcon size={18} />
        </ActionIcon>
      </Tooltip>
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
