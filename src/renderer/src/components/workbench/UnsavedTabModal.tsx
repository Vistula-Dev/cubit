import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { buttonClass } from '../controlClasses'
import { unsavedDialogProps } from './autosave'
import { DraftChanges } from './DraftChanges'
import { isUnkeptDraft } from './isUnkeptDraft'
import type { WorkbenchTabs } from './useWorkbenchTabs'

function UnsavedTabActions({
  tabs,
  shown,
  busy,
  onSave,
  onDiscard
}: {
  tabs: WorkbenchTabs
  shown: WorkbenchTabs['pending']
  busy: boolean
  onDiscard: () => void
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
        onClick={onDiscard}
      >
        {shown?.draft ? 'Discard changes' : 'Discard'}
      </Button>
      {shown?.guards.every((guard) => guard.save) && (
        <Button className={buttonClass} loading={busy} onClick={onSave}>
          {shown?.guards.some((guard) => guard.uploadTo) ? 'Upload' : 'Save'}
        </Button>
      )}
    </Group>
  )
}

function useUnsavedTabActions(tabs: WorkbenchTabs): {
  busy: boolean
  error: string | null
  finish: (action: 'save' | 'discard') => Promise<void>
} {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{
    pending: WorkbenchTabs['pending']
    error: string
  } | null>(null)
  const pending = tabs.pending
  const error = failure?.pending === pending ? failure?.error : null
  const finish = async (action: 'save' | 'discard'): Promise<void> => {
    if (!pending) return
    setBusy(true)
    setFailure(null)
    return await (async () => {
      for (const guard of pending.guards) {
        const issue = await guard[action]?.()
        if (issue) {
          setFailure({ pending, error: issue })
          return
        }
      }
      const issue = await pending.proceed()
      if (issue) return setFailure({ pending, error: issue })
      tabs.resolve()
    })()
      .catch(() => {
        setFailure({ pending, error: 'Could not ' + action + ' changes.' })
      })
      .finally(() => {
        setBusy(false)
      })
  }
  return { busy, error: error ?? null, finish }
}

export function UnsavedTabModal({ tabs }: { tabs: WorkbenchTabs }): React.JSX.Element {
  const { busy, error, finish } = useUnsavedTabActions(tabs)
  // Keeps the content in place while the closed dialog fades out.
  const pending = tabs.pending?.close || isUnkeptDraft(tabs.pending) ? null : tabs.pending
  const [shown, setShown] = useState(pending)
  if (pending && pending !== shown) setShown(pending)
  const canSave = shown?.guards.every((guard) => guard.save)
  const upload = shown?.guards.some((guard) => guard.uploadTo)
  const draft = shown?.draft
  return (
    <Modal
      {...unsavedDialogProps}
      centered
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      onClose={() => {
        if (!busy) tabs.resolve()
      }}
      opened={!!pending}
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
        {upload && (
          <Text size="sm">
            {shown?.guards
              .flatMap((guard) =>
                guard.uploadTo ? guard.describe().changes.map(({ label }) => label) : []
              )
              .join(', ')}
          </Text>
        )}
        {error && <Text role="alert">{error}</Text>}
        <UnsavedTabActions
          tabs={tabs}
          shown={shown}
          busy={busy}
          onDiscard={() => void finish('discard')}
          onSave={() => void finish('save')}
        />
      </Stack>
    </Modal>
  )
}
