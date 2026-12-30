import { Button, Group, Modal, Radio, Stack, Text } from '@mantine/core'
import { memo, useCallback, useState } from 'react'
import type { WorkbenchTab } from '../../models/workbenchTabs'
import { buttonClass, secondaryClass } from '../controlClasses'
import { unsavedDialogProps } from './autosave'
import {
  applyCloseChoices,
  countChoices,
  groupCloseDrafts,
  saveAllLocally,
  type CloseDraft,
  type CloseDraftGroup,
  type DraftChoice,
  type DraftChoices
} from './closeDrafts'
import type { PendingTabAction } from './useTabGuards'
import type { WorkbenchTabs } from './useWorkbenchTabs'

const groupTitles: Record<CloseDraftGroup['type'], string> = {
  'Work Item': 'Work Items',
  Project: 'Projects',
  Specification: 'Specifications',
  'Task breakdown': 'Task breakdowns',
  'New Work Item': 'New Work Items',
  'Tracker change': 'Tracker changes',
  'Unsent message': 'Unsent messages',
  'Message being sent': 'Messages being sent'
}

function choiceLabel(choice: DraftChoice, { guard }: CloseDraft): string {
  switch (choice) {
    case 'save':
      return 'Save'
    case 'keep':
      return 'Keep draft'
    case 'discard':
      return 'Discard'
    case 'open':
      return 'Keep open'
    case 'upload':
      return `Upload to ${guard.uploadTo}`
  }
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function draftDetails({ description, saveIssue }: CloseDraft): string {
  const { project, changes, discardNote } = description
  return [
    project,
    changes.length && `Changed: ${changes.map(({ label }) => label).join(', ')}`,
    // Without named changes, the note is the only description of the draft.
    !changes.length && discardNote,
    saveIssue && `Cannot be saved yet: ${saveIssue}`
  ]
    .filter(Boolean)
    .join(' · ')
}

const DraftRow = memo(function DraftRow({
  draft,
  name,
  choice,
  disabled,
  onChoose
}: {
  draft: CloseDraft
  name: string
  choice: DraftChoice | null
  disabled: boolean
  onChoose: (key: string, choice: DraftChoice) => void
}): React.JSX.Element {
  return (
    <Radio.Group
      label={name}
      description={draftDetails(draft)}
      value={choice}
      onChange={(value) => onChoose(draft.key, value as DraftChoice)}
      classNames={{
        label: '!text-foreground [overflow-wrap:anywhere]',
        description: '!text-foreground-secondary [overflow-wrap:anywhere]'
      }}
    >
      <Group gap="md" mt="xs">
        {draft.choices.map((option) => (
          <Radio
            key={option}
            value={option}
            label={choiceLabel(option, draft)}
            disabled={disabled}
            color="var(--color-foreground)"
            iconColor="var(--color-background)"
            classNames={{ label: '!text-foreground', radio: '!border-foreground-secondary' }}
          />
        ))}
      </Group>
    </Radio.Group>
  )
})

function ChoiceSummary({
  drafts,
  choices
}: {
  drafts: CloseDraft[]
  choices: DraftChoices
}): React.JSX.Element {
  const counts = countChoices(drafts, choices)
  return (
    <Text size="sm" role="status">
      {[
        `${counts.save} to save`,
        `${counts.keep} to keep as ${counts.keep === 1 ? 'draft' : 'drafts'}`,
        `${counts.discard} to discard`,
        `${counts.upload} to upload`,
        ...(counts.open ? [`${counts.open} to keep open`] : []),
        ...(counts.undecided ? [`${counts.undecided} undecided`] : [])
      ].join(' · ')}
    </Text>
  )
}

interface CloseForm {
  drafts: CloseDraft[]
  choices: DraftChoices
  busy: boolean
  error: string | null
  choose: (key: string, choice: DraftChoice) => void
  saveAll: () => void
  apply: () => Promise<void>
}

function useCloseForm(
  pending: PendingTabAction,
  tabs: WorkbenchTabs,
  busy: boolean,
  setBusy: (busy: boolean) => void
): CloseForm {
  const [drafts, setDrafts] = useState(pending.close?.drafts ?? [])
  const [choices, setChoices] = useState<DraftChoices>({})
  const [error, setError] = useState<string | null>(null)
  const choose = useCallback(
    (key: string, choice: DraftChoice): void =>
      setChoices((current) => ({ ...current, [key]: choice })),
    []
  )
  const apply = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const { error, settled, outcome } = await applyCloseChoices(drafts, choices, tabs.keepViews)
    setBusy(false)
    if (error) {
      setDrafts(drafts.filter(({ key }) => !settled.includes(key)))
      setError(error)
      return
    }
    pending.proceed(outcome)
    tabs.resolve()
  }
  return {
    drafts,
    choices,
    busy,
    error,
    choose,
    saveAll: () => setChoices(saveAllLocally(drafts)),
    apply
  }
}

function DraftGroups({
  form,
  nameOf
}: {
  form: CloseForm
  nameOf: (draft: CloseDraft) => string
}): React.JSX.Element {
  return (
    <Stack className="max-h-[50vh] overflow-y-auto">
      {groupCloseDrafts(form.drafts).map(({ type, drafts }) => (
        <section key={type} aria-label={groupTitles[type]}>
          <Text fw={600} mb="xs">
            {groupTitles[type]}
          </Text>
          <Stack gap="md">
            {drafts.map((draft) => (
              <DraftRow
                key={draft.key}
                draft={draft}
                name={nameOf(draft)}
                choice={form.choices[draft.key] ?? null}
                disabled={form.busy}
                onChoose={form.choose}
              />
            ))}
          </Stack>
        </section>
      ))}
    </Stack>
  )
}

function CloseActions({
  form,
  tabs,
  closesWindow
}: {
  form: CloseForm
  tabs: WorkbenchTabs
  closesWindow: boolean
}): React.JSX.Element {
  const { drafts, choices, busy } = form
  return (
    <Group justify="flex-end">
      <Button className={secondaryClass} disabled={busy} onClick={tabs.resolve}>
        Cancel
      </Button>
      <Button className={secondaryClass} disabled={busy} onClick={form.saveAll}>
        Save all locally
      </Button>
      <Button
        type="submit"
        className={buttonClass}
        loading={busy}
        disabled={drafts.some(({ key }) => !choices[key])}
      >
        {closesWindow ? 'Close window' : 'Close tabs'}
      </Button>
    </Group>
  )
}

function CloseDraftsForm({
  pending,
  tabs,
  title,
  busy,
  onBusy
}: {
  pending: PendingTabAction
  tabs: WorkbenchTabs
  title: (tab: WorkbenchTab) => string
  busy: boolean
  onBusy: (busy: boolean) => void
}): React.JSX.Element {
  const form = useCloseForm(pending, tabs, busy, onBusy)
  const { drafts, choices } = form
  const nameOf = ({ description, tabIds }: CloseDraft): string => {
    const tab = tabs.session.tabs.find(({ id }) => id === tabIds[0])
    return description.name || (tab ? title(tab) : description.type)
  }
  const { tabCount = 0, closesWindow = false } = pending.close ?? {}
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.apply()
      }}
    >
      <Stack>
        <Text>
          {`${plural(tabCount, 'tab')} closing. ${plural(drafts.length, 'draft')} ${drafts.length === 1 ? 'needs' : 'need'} a decision.`}
        </Text>
        <DraftGroups form={form} nameOf={nameOf} />
        <ChoiceSummary drafts={drafts} choices={choices} />
        {form.error && <Text role="alert">{form.error}</Text>}
        <CloseActions form={form} tabs={tabs} closesWindow={closesWindow} />
      </Stack>
    </form>
  )
}

/** Asks what to do with each draft when several tabs or a window close. */
export function CloseDraftsDialog({
  tabs,
  title
}: {
  tabs: WorkbenchTabs
  title: (tab: WorkbenchTab) => string
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const pending = tabs.pending?.close ? tabs.pending : null
  return (
    <Modal
      {...unsavedDialogProps}
      centered
      size="lg"
      title="Unsaved changes"
      // The form leaves with the pending close, so there is nothing to fade out.
      transitionProps={{ duration: 0 }}
      opened={!!pending}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
      onClose={tabs.resolve}
    >
      {pending && (
        <CloseDraftsForm pending={pending} tabs={tabs} title={title} busy={busy} onBusy={setBusy} />
      )}
    </Modal>
  )
}
