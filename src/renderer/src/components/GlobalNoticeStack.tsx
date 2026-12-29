import { Button, Group, Text } from '@mantine/core'
import { WarningCircleIcon, XIcon } from '@phosphor-icons/react'
import { createContext, useContext, useState, type HTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FieldAction } from './FieldHeader'

const GlobalNoticeContext = createContext<HTMLDivElement | null>(null)

export interface NoticeToastProps extends Pick<
  HTMLAttributes<HTMLDivElement>,
  'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'
> {
  variant?: 'error' | 'info'
  role?: 'alert' | 'status'
  children: ReactNode
  actions?: ReactNode
  onDismiss?: () => void
  dismissLabel?: string
  dismissDisabled?: boolean
}

export function NoticeAction({
  children,
  disabled,
  onClick
}: {
  children: ReactNode
  disabled?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <Button
      size="compact-sm"
      className="!bg-background !text-foreground hover:!bg-foreground-secondary/20 disabled:!opacity-50"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

export function NoticeToast({
  variant = 'info',
  role,
  children,
  actions,
  onDismiss,
  dismissLabel = 'Dismiss notice',
  dismissDisabled = false,
  ...handlers
}: NoticeToastProps): React.JSX.Element {
  const isError = variant === 'error'
  return (
    <Group
      {...handlers}
      role={role ?? (isError ? 'alert' : 'status')}
      align="flex-start"
      wrap="nowrap"
      gap="sm"
      className={`pointer-events-auto w-full rounded-md border bg-background-secondary p-3 text-foreground shadow-lg ${
        isError ? 'border-danger/60' : 'border-foreground-secondary/30'
      }`}
    >
      {isError && (
        <WarningCircleIcon size={18} className="mt-0.5 shrink-0 text-danger" aria-hidden />
      )}
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {(actions || onDismiss) && (
        <Group gap={4} wrap="nowrap" className="shrink-0">
          {actions}
          {onDismiss && (
            <FieldAction label={dismissLabel} disabled={dismissDisabled} onClick={onDismiss}>
              <XIcon size={18} aria-hidden />
            </FieldAction>
          )}
        </Group>
      )}
    </Group>
  )
}

export function GlobalNotice(props: NoticeToastProps): React.JSX.Element {
  const container = useContext(GlobalNoticeContext)
  const toast = <NoticeToast {...props} />
  return container ? createPortal(toast, container) : toast
}

export function DismissibleErrorNotice({
  message,
  dismissLabel = 'Dismiss error'
}: {
  message: string | null | undefined
  dismissLabel?: string
}): React.JSX.Element | null {
  const [dismissed, setDismissed] = useState<string | null>(null)
  // Once the error clears, the same message is news again.
  if (!message && dismissed) setDismissed(null)
  if (!message || dismissed === message) return null
  return (
    <GlobalNotice
      variant="error"
      dismissLabel={dismissLabel}
      onDismiss={() => setDismissed(message)}
    >
      <Text size="sm">{message}</Text>
    </GlobalNotice>
  )
}

export function GlobalNoticeHost({ children }: { children: ReactNode }): React.JSX.Element {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <GlobalNoticeContext.Provider value={container}>
      {children}
      <div
        ref={setContainer}
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(28rem,calc(100vw-2rem))] flex-col items-end gap-2"
      />
    </GlobalNoticeContext.Provider>
  )
}
