import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useState, useSyncExternalStore } from 'react'
import { buttonClass, secondaryClass } from '../controlClasses'
import { unsavedDialogProps } from './autosave'
import type { UnkeptParts } from './tabContext'
import { UnkeptPartList } from './UnkeptPartList'
import type { PendingTabAction } from './useTabGuards'
import type { WorkbenchTabs } from './useWorkbenchTabs'

/** Follows the parts of several drafts, because both views of a split tab can hold one. */
function useUnkeptCount(all: UnkeptParts[]): number {
  return useSyncExternalStore(
    (listener) => {
      const stops = all.map(({ subscribe }) => subscribe(listener))
      return () => stops.forEach((stop) => stop())
    },
    () => all.reduce((count, parts) => count + parts.getSnapshot().length, 0)
  )
}

function UnkeptDraftActions({
  busy,
  stored,
  onCancel,
  onFinish
}: {
  busy: boolean
  stored: boolean
  onCancel: () => void
  onFinish: (discard: boolean) => void
}): React.JSX.Element {
  return (
    <Group justify="flex-end">
      <Button className={secondaryClass} disabled={busy} onClick={onCancel}>
        Cancel
      </Button>
      <Button className={secondaryClass} disabled={busy} onClick={() => onFinish(true)}>
        Discard message
      </Button>
      <Button
        className={buttonClass}
        disabled={!stored}
        loading={busy}
        onClick={() => onFinish(false)}
      >
        Keep draft and close
      </Button>
    </Group>
  )
}

function UnkeptDraftForm({
  pending,
  busy,
  onBusy,
  onResolve
}: {
  pending: PendingTabAction
  busy: boolean
  onBusy: (busy: boolean) => void
  onResolve: () => void
}): React.JSX.Element {
  const [error, setError] = useState(pending.error ?? null)
  const all = pending.guards.flatMap(({ unkept }) => unkept ?? [])
  const unkeptCount = useUnkeptCount(all)
  const finish = async (discard: boolean): Promise<void> => {
    onBusy(true)
    setError(null)
    if (discard) for (const guard of pending.guards) await guard.discard()
    const issue = await pending.proceed()
    onBusy(false)
    if (issue) setError(issue)
    else onResolve()
  }
  return (
    <Stack>
      <Text>
        {unkeptCount
          ? 'Closing now would lose these files. Wait until they are stored, or remove them.'
          : error
            ? 'Closing now would lose your message.'
            : 'Your message is stored and can be closed.'}
      </Text>
      {all.map((parts, index) => (
        <UnkeptPartList key={index} parts={parts} disabled={busy} />
      ))}
      {error && <Text role="alert">{error}</Text>}
      <UnkeptDraftActions
        busy={busy}
        stored={!unkeptCount}
        onCancel={onResolve}
        onFinish={(discard) => void finish(discard)}
      />
    </Stack>
  )
}

/** Warns when closing a view would lose a part of an unsent message that is not stored yet. */
export function UnkeptDraftModal({ tabs }: { tabs: WorkbenchTabs }): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const pending = tabs.pending?.keeps ? tabs.pending : null
  return (
    <Modal
      {...unsavedDialogProps}
      centered
      title="Unsent message"
      // The form leaves with the pending close, so there is nothing to fade out.
      transitionProps={{ duration: 0 }}
      opened={!!pending}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
      onClose={tabs.resolve}
    >
      {pending && (
        <UnkeptDraftForm pending={pending} busy={busy} onBusy={setBusy} onResolve={tabs.resolve} />
      )}
    </Modal>
  )
}
