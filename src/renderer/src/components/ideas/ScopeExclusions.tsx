import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core'
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { ScopeExclusion, ScopeSubject } from '../../../../shared/ideas/scopeExclusions'
import { IconButton } from '../IconButton'
import { buttonClass, inputClasses } from '../controlClasses'

/** Tells whether the exclusion was saved. */
export type ExcludeScope = (subject: ScopeSubject, reason: string) => Promise<boolean>

function ExcludeScopeForm({
  onSubmit
}: {
  onSubmit: (reason: string) => Promise<void>
}): React.JSX.Element {
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        setPending(true)
        void onSubmit(reason.trim()).finally(() => setPending(false))
      }}
    >
      <Stack gap="sm">
        <Textarea
          classNames={inputClasses}
          label="Reason"
          description="Shown when tickets are drafted. Later revisions keep it until you include it again."
          value={reason}
          required
          autosize
          minRows={2}
          data-autofocus
          onChange={(event) => setReason(event.currentTarget.value)}
        />
        <Button className={buttonClass} type="submit" disabled={pending || !reason.trim()}>
          Exclude
        </Button>
      </Stack>
    </form>
  )
}

/** Resolves a gap by leaving its subject out of the revision, for a reason the user must give. */
export function ExcludeScopeButton({
  subject,
  message,
  disabled,
  onExclude
}: {
  subject: ScopeSubject
  message: string
  disabled: boolean
  onExclude: ExcludeScope
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button
        size="compact-xs"
        className="!bg-background !text-foreground hover:!bg-foreground/10 disabled:!opacity-50"
        disabled={disabled}
        onClick={() => setOpened(true)}
      >
        Exclude…
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Exclude from this revision"
        centered
        size="sm"
        classNames={{
          content: '!bg-background !text-foreground',
          header: '!bg-background !text-foreground',
          close: 'sidebar-button'
        }}
      >
        <Text size="sm" mb="sm" className="break-words !text-foreground-secondary">
          {message}
        </Text>
        <ExcludeScopeForm
          onSubmit={async (reason) => {
            if (await onExclude(subject, reason)) setOpened(false)
          }}
        />
      </Modal>
    </>
  )
}

/** The scope that a revision leaves out now. Without `onInclude` it can only be read. */
export function ExcludedScope({
  exclusions,
  onInclude
}: {
  exclusions: ScopeExclusion[]
  onInclude?: (subject: ScopeSubject) => void
}): React.JSX.Element | null {
  if (!exclusions.length) return null
  return (
    <section aria-label="Excluded scope">
      <Text size="sm" fw={600}>
        {exclusions.length} excluded from this revision
      </Text>
      <ul className="m-0 list-none space-y-2 p-0 pt-1">
        {exclusions.map(({ kind, recordId, text, reason }) => (
          <li key={`${kind}:${recordId}`}>
            <Group gap="xs" wrap="nowrap" justify="space-between" align="start">
              <div className="min-w-0 break-words">
                <Text size="sm">{text}</Text>
                <Text size="sm" className="whitespace-pre-wrap !text-foreground-secondary">
                  Reason: {reason}
                </Text>
              </div>
              {onInclude && (
                <IconButton
                  label={`Include “${text}” again`}
                  icon={<ArrowCounterClockwiseIcon aria-hidden size={16} />}
                  onClick={() => onInclude({ kind, recordId })}
                />
              )}
            </Group>
          </li>
        ))}
      </ul>
    </section>
  )
}
