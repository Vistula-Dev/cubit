import { Button, Checkbox, Group, Modal, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { buttonClass, secondaryClass } from '../controlClasses'
import { useSettings } from '../workbench/useSettings'
import type { PasteRequest } from './terminalPaste'

interface PasteQuestionProps {
  paste: PasteRequest
  shell: string
  onClose: () => void
}

function PasteOptions({ paste, onClose }: Omit<PasteQuestionProps, 'shell'>): React.JSX.Element {
  const { request } = useSettings()
  const [skip, setSkip] = useState(false)
  const accept = (asOneLine: boolean): void => {
    if (skip)
      void request({ action: 'patch', patch: { 'terminal.askBeforeMultilinePaste': false } })
    paste.accept(asOneLine)
    onClose()
  }
  return (
    <>
      <Checkbox
        label="Do not ask again"
        checked={skip}
        onChange={(event) => setSkip(event.currentTarget.checked)}
        classNames={{
          label: '!text-foreground',
          input: '!bg-background !border-foreground-secondary',
          icon: '!text-foreground'
        }}
      />
      <Group justify="end">
        <Button data-autofocus className={secondaryClass} onClick={onClose}>
          Cancel
        </Button>
        <Button className={secondaryClass} onClick={() => accept(true)}>
          Paste as one line
        </Button>
        <Button className={buttonClass} onClick={() => accept(false)}>
          Paste
        </Button>
      </Group>
    </>
  )
}

export function PasteQuestion({ paste, shell, onClose }: PasteQuestionProps): React.JSX.Element {
  const name = shell.toLowerCase() === 'cmd' ? 'Command Prompt' : shell
  return (
    <Modal
      opened
      centered
      size="lg"
      returnFocus={false}
      onClose={onClose}
      title={`Paste ${paste.lines} lines into ${name}?`}
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: '!text-foreground'
      }}
    >
      <Stack gap="sm">
        <Text>Each line runs immediately.</Text>
        <pre className="max-h-64 overflow-auto rounded bg-background-secondary p-3 whitespace-pre-wrap break-all">
          {paste.text}
        </pre>
        <PasteOptions paste={paste} onClose={onClose} />
      </Stack>
    </Modal>
  )
}
