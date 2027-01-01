import { Button, Group, Modal, Radio, Stack, Text, Tooltip, VisuallyHidden } from '@mantine/core'
import {
  AppWindowIcon,
  CloudArrowUpIcon,
  FloppyDiskIcon,
  NotePencilIcon,
  QuestionIcon,
  TrashIcon,
  type Icon
} from '@phosphor-icons/react'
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
import { UnkeptPartList } from './UnkeptPartList'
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
      className="rounded bg-background-secondary p-3"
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
      {draft.guard.unkept && <UnkeptPartList parts={draft.guard.unkept} disabled={disabled} />}
    </Radio.Group>
  )
})

interface ChoiceCount {
  count: number
  /** Completes the count, such as "to save". */
  meaning: string
  icon: Icon
}

function ChoiceCountItem({ count, meaning, icon: CountIcon }: ChoiceCount): React.JSX.Element {
  return (
    <Tooltip
      label={meaning[0].toUpperCase() + meaning.slice(1)}
      events={{ hover: true, focus: true, touch: true }}
    >
      <Group gap={4} wrap="nowrap" tabIndex={0}>
        <CountIcon aria-hidden size={18} />
        <Text component="span" size="sm">
          {count}
          <VisuallyHidden> {meaning}</VisuallyHidden>
        </Text>
      </Group>
    </Tooltip>
  )
}

function ChoiceSummary({
  drafts,
  choices
}: {
  drafts: CloseDraft[]
  choices: DraftChoices
}): React.JSX.Element {
  const counts = countChoices(drafts, choices)
  const items: ChoiceCount[] = [
    { count: counts.save, meaning: 'to save', icon: FloppyDiskIcon },
    {
      count: counts.keep,
      meaning: `to keep as ${counts.keep === 1 ? 'draft' : 'drafts'}`,
      icon: NotePencilIcon
    },
    { count: counts.discard, meaning: 'to discard', icon: TrashIcon },
    { count: counts.upload, meaning: 'to upload', icon: CloudArrowUpIcon },
    ...(counts.open ? [{ count: counts.open, meaning: 'to keep open', icon: AppWindowIcon }] : []),
    ...(counts.undecided
      ? [{ count: counts.undecided, meaning: 'undecided', icon: QuestionIcon }]
      : [])
  ]
  return (
    <Group gap="lg" role="status">
      {items.map((item) => (
        <ChoiceCountItem key={item.icon.displayName} {...item} />
      ))}
    </Group>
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
    const kept = pending.close?.kept ?? []
    const { error, settled, outcome } = await applyCloseChoices(
      [...drafts, ...kept],
      { ...choices, ...saveAllLocally(kept) },
      tabs.keepViews
    )
    const issue = error ?? (await pending.proceed(outcome))
    setBusy(false)
    if (issue) {
      setDrafts(drafts.filter(({ key }) => !settled.includes(key)))
      setError(issue)
      return
    }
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
    <Stack className="max-h-[50vh] overflow-y-auto pr-2">
      {groupCloseDrafts(form.drafts).map(({ type, drafts }) => (
        <section key={type} aria-label={groupTitles[type]}>
          <Text fw={600} mb="xs">
            {groupTitles[type]}
          </Text>
          <Stack gap="xs">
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
