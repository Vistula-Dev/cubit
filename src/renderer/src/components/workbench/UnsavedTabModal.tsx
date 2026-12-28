import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { buttonClass } from '../controlClasses'
import { unsavedDialogProps } from './autosave'
import { DraftChanges } from './DraftChanges'
import type { WorkbenchTabs } from './useWorkbenchTabs'

function UnsavedTabActions({
  tabs,
  shown,
  busy,
  onSave
}: {
  tabs: WorkbenchTabs
  shown: WorkbenchTabs['pending']
  busy: boolean
  onSave: () => void
}): React.JSX.Element {
  return (
    <Group justify="flex-end">
      <Button
        className="!bg-background-secondary !text-foreground"
        disabled={busy}
        onClick={tabs.resolve}
      >
        Cancel
      </Button>
      <Button
        className="!bg-background-secondary !text-foreground"
        disabled={busy}
        onClick={() => {
          tabs.pending?.guards.forEach((guard) => guard.discard())
          tabs.pending?.proceed()
          tabs.resolve()
        }}
      >
        {shown?.draft ? 'Discard changes' : 'Discard'}
      </Button>
      {shown?.guards.every((guard) => guard.save) && (
        <Button className={buttonClass} loading={busy} onClick={onSave}>
          {shown?.guards.some((guard) => guard.saveLabel === 'Upload') ? 'Upload' : 'Save'}
        </Button>
      )}
    </Group>
  )
}

function useUnsavedTabSave(tabs: WorkbenchTabs): {
  busy: boolean
  error: string | null
  save: () => Promise<void>
} {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{
    pending: WorkbenchTabs['pending']
    error: string
  } | null>(null)
  const pending = tabs.pending
  const error = failure?.pending === pending ? failure?.error : null
  const save = async (): Promise<void> => {
    if (!pending) return
    setBusy(true)
    setFailure(null)
    return await (async () => {
      for (const guard of pending.guards) {
        const issue = await guard.save?.()
        if (issue) {
          setFailure({ pending, error: issue })
          return
        }
      }
      pending.proceed()
      tabs.resolve()
    })()
      .catch(() => {
        setFailure({ pending, error: 'Could not save changes.' })
      })
      .finally(() => {
        setBusy(false)
      })
  }
  return { busy, error: error ?? null, save }
}

function FloatingWindowModal({ opened }: { opened: boolean }): React.JSX.Element {
  return (
    <Modal
      centered
      opened={opened}
      onClose={() => undefined}
      withCloseButton={false}
      closeOnClickOutside={false}
      closeOnEscape={false}
      title="Opening floating window"
    >
      <Text>Saving the views before opening their window…</Text>
    </Modal>
  )
}

export function UnsavedTabModal({ tabs }: { tabs: WorkbenchTabs }): React.JSX.Element {
  const { busy, error, save } = useUnsavedTabSave(tabs)
  // Keeps the content in place while the closed dialog fades out.
  const [shown, setShown] = useState(tabs.pending)
  if (tabs.pending && tabs.pending !== shown) setShown(tabs.pending)
  const canSave = shown?.guards.every((guard) => guard.save)
  const upload = shown?.guards.some((guard) => guard.saveLabel === 'Upload')
  const draft = shown?.draft
  return (
    <>
      <FloatingWindowModal opened={tabs.transferring} />
      <Modal
        {...unsavedDialogProps}
        centered
        closeOnClickOutside={!busy}
        closeOnEscape={!busy}
        onClose={() => {
          if (!busy) tabs.resolve()
        }}
        opened={!!tabs.pending}
        size={draft ? 'lg' : undefined}
        title={upload ? 'Unuploaded tracker changes' : 'Unsaved changes'}
        withCloseButton={!busy}
      >
        <Stack>
          <Text>
            {upload
              ? 'Upload tracker changes before closing or replacing this tab?'
              : canSave
                ? 'Save changes before closing or replacing this tab?'
                : 'Discard the unsaved draft before closing or replacing this tab?'}
          </Text>
          {draft && <DraftChanges key={draft.id} draft={draft} />}
          {error && <Text role="alert">{error}</Text>}
          <UnsavedTabActions tabs={tabs} shown={shown} busy={busy} onSave={() => void save()} />
        </Stack>
      </Modal>
    </>
  )
}
