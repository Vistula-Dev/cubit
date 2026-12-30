import { Button, Group, Stack, Text } from '@mantine/core'
import { WarningCircleIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { DialogFrame } from './ConfirmationModal'
import { buttonClass, secondaryClass } from './controlClasses'

export interface ConsequenceDialogProps {
  title: string
  objectName: string
  lost: string[]
  kept: string[]
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => Promise<string | null>
  onClose: () => void
  children?: ReactNode
}

interface FocusTarget {
  focus: (options?: FocusOptions) => void
  isConnected?: boolean
}

function isFocusTarget(value: unknown): value is FocusTarget {
  return (
    typeof value === 'object' &&
    value !== null &&
    'focus' in value &&
    typeof value.focus === 'function'
  )
}

function currentOpener(): FocusTarget | null {
  if (typeof document === 'undefined') return null
  const active = document.activeElement
  if (!active || active === document.body || !isFocusTarget(active)) return null
  return active
}

function restoreFocus(target: FocusTarget | null): void {
  if (!target || target.isConnected === false) return
  target.focus({ preventScroll: true })
}

function useConsequenceDialog(
  onConfirm: () => Promise<string | null>,
  onClose: () => void
): {
  working: boolean
  error: string | null
  cancelRef: RefObject<HTMLButtonElement | null>
  confirm: () => Promise<void>
  cancel: () => void
} {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  // A second click or Escape can arrive before the locked render is committed.
  const workingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const opener = currentOpener()
    cancelRef.current?.focus()
    return () => {
      mountedRef.current = false
      restoreFocus(opener)
    }
  }, [])

  const cancel = (): void => {
    if (workingRef.current) return
    onClose()
  }

  const confirm = async (): Promise<void> => {
    if (workingRef.current) return
    workingRef.current = true
    setWorking(true)
    setError(null)
    const failure = await onConfirm().catch(() => 'The action could not be completed.')
    if (!mountedRef.current) return
    if (failure === null) {
      onClose()
      return
    }
    workingRef.current = false
    setWorking(false)
    setError(failure)
  }

  return { working, error, cancelRef, confirm, cancel }
}

export function ConsequenceList({
  heading,
  items,
  tone,
  empty
}: {
  heading: string
  items: string[]
  tone: 'lost' | 'kept'
  /** Shown in place of the items when there are none. Without it the list is left out. */
  empty?: string
}): React.JSX.Element | null {
  if (items.length === 0 && !empty) return null
  return (
    <Stack gap={4}>
      <Text
        size="sm"
        fw={600}
        className={tone === 'lost' ? 'text-foreground' : 'text-foreground-secondary'}
      >
        {heading}
      </Text>
      {items.length === 0 ? (
        <Text size="sm" className="!text-foreground-secondary">
          {empty}
        </Text>
      ) : (
        <ul
          aria-label={heading}
          className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-foreground"
        >
          {items.map((item, index) => (
            <li key={`${index}-${item}`} className="break-words">
              {item}
            </li>
          ))}
        </ul>
      )}
    </Stack>
  )
}

function ConsequenceError({ message }: { message: string }): React.JSX.Element {
  return (
    <Group
      role="alert"
      align="flex-start"
      wrap="nowrap"
      gap="xs"
      className="rounded-md border border-danger/60 bg-background-secondary p-3 text-foreground"
    >
      <WarningCircleIcon size={18} className="mt-0.5 shrink-0 text-danger" aria-hidden />
      <Text size="sm" className="min-w-0 flex-1 break-words">
        {message}
      </Text>
    </Group>
  )
}

function ConsequenceActions({
  cancelRef,
  cancelLabel,
  confirmLabel,
  destructive,
  working,
  onCancel,
  onConfirm
}: {
  cancelRef: RefObject<HTMLButtonElement | null>
  cancelLabel: string
  confirmLabel: string
  destructive: boolean
  working: boolean
  onCancel: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const confirmClass = destructive
    ? '!bg-danger !text-foreground hover:!bg-danger disabled:!opacity-50'
    : buttonClass
  return (
    <Group justify="flex-end" gap="xs">
      <Button
        ref={cancelRef}
        data-autofocus
        className={secondaryClass}
        disabled={working}
        onClick={onCancel}
        type="button"
      >
        {cancelLabel}
      </Button>
      <Button
        className={confirmClass}
        disabled={working}
        loading={working}
        loaderProps={{
          color: destructive ? 'var(--color-foreground)' : 'var(--color-background)'
        }}
        onClick={onConfirm}
        type="button"
      >
        {confirmLabel}
      </Button>
    </Group>
  )
}

/** Confirms an irreversible action by naming what is lost and what stays. */
export function ConsequenceDialog({
  title,
  objectName,
  lost,
  kept,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onClose,
  children
}: ConsequenceDialogProps): React.JSX.Element {
  const { working, error, cancelRef, confirm, cancel } = useConsequenceDialog(onConfirm, onClose)
  return (
    <DialogFrame title={title} onClose={cancel} locked={working} returnFocus={false}>
      <Stack gap="sm">
        <Text fw={600} className="break-words text-foreground">
          {objectName}
        </Text>
        <ConsequenceList heading="You lose" items={lost} tone="lost" />
        <ConsequenceList heading="Stays" items={kept} tone="kept" />
        {children}
        {error !== null && <ConsequenceError message={error} />}
        <ConsequenceActions
          cancelRef={cancelRef}
          cancelLabel={cancelLabel}
          confirmLabel={confirmLabel}
          destructive={destructive}
          working={working}
          onCancel={cancel}
          onConfirm={() => void confirm()}
        />
      </Stack>
    </DialogFrame>
  )
}
