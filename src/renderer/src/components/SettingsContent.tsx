import { FieldAction, FieldHeader } from './FieldHeader'
import DiagnosticsContent from './DiagnosticsContent'
import { FontPreference } from './FontPreference'
import { ModelTargetSelect } from './ModelTargetSelect'
import { IntegrationSettings } from '../integrations/IntegrationSettings'
import { useModelTargets } from '../utils/useModelTargets'
import type { ConversationModelTarget } from '../../../shared/conversations'
import {
  Box,
  Button,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Switch,
  Tabs,
  Text,
  Textarea,
  TextInput
} from '@mantine/core'
import { ArrowSquareOutIcon, BracketsCurlyIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { z } from 'zod'
import {
  defaultSettings,
  preferenceSchema,
  type PreferenceKey,
  type Preferences
} from '../../../shared/settings'
import { providerNames } from '../../../shared/providers'
import { useSettings } from '../utils/useSettings'
import { FileTypeIcon } from './FileViewerRow'
import { DeleteConfirmationControl } from './DeleteConfirmationControl'
import { usePreferenceDraft, type PreferenceDraft } from '../utils/usePreferenceDraft'

interface PreferenceField {
  key: PreferenceKey
  label: string
  description: string
  step?: number
  options?: { value: string; label: string }[]
  section?: string
}
const fields: PreferenceField[] = [
  {
    key: 'projects.defaultRepositoryLocation',
    label: 'Default repository location',
    description: 'Parent folder for new repositories. ~ refers to your home directory.'
  },
  {
    key: 'github.pullRequestTarget',
    label: 'Default pull request target',
    description:
      'Choose which branch to preselect when creating a pull request. If the source branch is unavailable, use the Project default.',
    options: [
      { value: 'project-default', label: 'Project default branch' },
      { value: 'work-item-source', label: 'Work Item source branch' }
    ]
  },
  {
    key: 'github.autoPublishBranches',
    label: 'Automatically publish new task branches',
    description:
      'Publish the starting commit when a task branch is created. Later changes and pull requests are published manually.'
  },
  {
    key: 'implementation.target',
    label: 'Implementation model',
    description: 'Default model target and reasoning effort for implementation conversations.'
  },
  {
    key: 'planning.estimateTarget',
    label: 'Difficulty estimate model',
    description: 'Default model target and reasoning effort for difficulty estimates.'
  },
  {
    key: 'planning.planningTarget',
    label: 'Planning model',
    description: 'Default model target and reasoning effort for planning conversations.'
  },
  {
    key: 'search.fuzzy',
    label: 'Fuzzy search by default',
    description:
      'Enable fuzzy matching whenever search opens. The search toggle can override this for the current search.'
  },
  {
    key: 'workItem.richTextControls',
    label: 'Work item rich text controls',
    description:
      'Show formatting buttons in work item descriptions. Formatting and Markdown remain supported.'
  },
  {
    key: 'appearance.fontFamily',
    label: 'Interface font',
    description:
      'Used wherever no other font applies. Select a font or enter a font family and fallbacks.',
    section: 'fonts'
  },
  {
    key: 'appearance.chatFontFamily',
    label: 'Chat font',
    description:
      'Used in chat messages and composer content. Select a font or enter a font family and fallbacks.',
    section: 'fonts'
  },
  {
    key: 'appearance.codeFontFamily',
    label: 'Code font',
    description:
      'Used in Markdown inline code and code blocks. Select a font or enter a font family and fallbacks.',
    section: 'fonts'
  },
  {
    key: 'appearance.fontSize',
    label: 'UI font size',
    description: 'Base text size in pixels.'
  },
  {
    key: 'appearance.zoom',
    label: 'UI zoom',
    description: 'Scale the entire interface. 1 means 100%.',
    step: 0.05
  },
  {
    key: 'sidebar.groupByProject',
    label: 'Group conversations by project',
    description: 'Use project groups instead of a flat list.'
  },
  {
    key: 'sidebar.split',
    label: 'Sidebar conversation space',
    description: 'Percentage of sidebar space reserved for conversations.'
  },
  {
    key: 'terminal.fontFamily',
    label: 'Terminal font family',
    description:
      'Select a font or enter a font family and fallbacks. A monospace font is recommended.',
    section: 'fonts'
  },
  {
    key: 'terminal.fontSize',
    label: 'Terminal font size',
    description: 'Terminal text size in pixels.'
  },
  {
    key: 'terminal.cursorBlink',
    label: 'Terminal cursor blinking',
    description: 'Blink the cursor in open terminals.'
  },
  {
    key: 'terminal.scrollback',
    label: 'Terminal scrollback',
    description: 'Maximum retained lines above the visible terminal.'
  },
  {
    key: 'conversation.defaultProvider',
    label: 'Default conversation provider',
    description:
      'New conversations use this provider’s default model and reasoning effort. Existing selections are retained.'
  }
]
const buttonClass = '!bg-background-secondary !text-foreground !border-foreground-secondary/30'
const preferenceSections = {
  projects: 'Projects',
  github: 'GitHub',
  planning: 'Planning',
  implementation: 'Implementation',
  appearance: 'Appearance',
  fonts: 'Fonts',
  sidebar: 'Sidebar',
  search: 'Search',
  workItem: 'Work Items',
  terminal: 'Terminal',
  conversation: 'Conversations'
}

interface PreferenceInputProps {
  id: string
  field: PreferenceField
  value: Preferences[PreferenceKey]
  onChange: (value: Preferences[PreferenceKey]) => void
}

function BooleanPreference({
  id,
  field,
  value,
  onChange
}: PreferenceInputProps): React.JSX.Element {
  return (
    <Switch
      id={id}
      aria-label={field.label}
      checked={value === true}
      onChange={(event) => onChange(event.currentTarget.checked)}
      styles={{
        track: {
          backgroundColor: value
            ? 'var(--color-foreground-secondary)'
            : 'var(--color-background-secondary)',
          borderColor: 'var(--color-foreground-secondary)'
        },
        thumb: { backgroundColor: 'var(--color-foreground)' }
      }}
    />
  )
}

function StageModelPreference({
  id,
  value,
  onChange
}: {
  id: string
  value: ConversationModelTarget | null
  onChange: (value: ConversationModelTarget) => void
}): React.JSX.Element {
  const targets = useModelTargets()
  return (
    <ModelTargetSelect
      id={id}
      active={false}
      disabled={false}
      selected={value}
      targets={targets}
      onSelect={onChange}
    />
  )
}

function PreferenceInput({ id, field, value, onChange }: PreferenceInputProps): React.JSX.Element {
  if (field.section === 'fonts')
    return (
      <FontPreference
        id={id}
        label={field.label}
        value={typeof value === 'string' ? value : ''}
        onChange={onChange}
      />
    )
  if (
    field.key === 'planning.estimateTarget' ||
    field.key === 'planning.planningTarget' ||
    field.key === 'implementation.target'
  )
    return (
      <StageModelPreference
        id={id}
        value={typeof value === 'object' ? value : null}
        onChange={onChange}
      />
    )
  const props = { id, 'aria-label': field.label }
  const constraints = z.toJSONSchema(preferenceSchema.shape[field.key])
  if (constraints.type === 'boolean' || typeof value === 'boolean')
    return <BooleanPreference id={id} field={field} value={value} onChange={onChange} />
  if (typeof value === 'number')
    return (
      <NumberInput
        {...props}
        min={constraints.minimum}
        max={constraints.maximum}
        step={field.step ?? 1}
        allowDecimal={field.step !== undefined}
        value={value}
        onChange={(next) => {
          if (typeof next === 'number') onChange(next)
        }}
      />
    )
  if (field.options || field.key === 'conversation.defaultProvider')
    return (
      <Select
        {...props}
        data={
          field.options ?? Object.entries(providerNames).map(([value, label]) => ({ value, label }))
        }
        allowDeselect={false}
        value={typeof value === 'string' ? value : null}
        onChange={(next) => {
          if (next) onChange(next)
        }}
      />
    )
  return (
    <TextInput
      {...props}
      spellCheck={false}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  )
}

function PreferenceHeader({
  id,
  field,
  resetDisabled,
  onReset
}: {
  id: string
  field: PreferenceField
  resetDisabled: boolean
  onReset: () => void
}): React.JSX.Element {
  return (
    <FieldHeader
      id={id}
      label={field.label}
      description={field.description}
      onReset={onReset}
      resetDisabled={resetDisabled}
      resetLabel="Reset to default"
    >
      <FieldAction label={field.key}>
        <BracketsCurlyIcon size={16} aria-hidden />
      </FieldAction>
    </FieldHeader>
  )
}

function PreferenceControl({
  field,
  value,
  onChange,
  saving
}: Omit<PreferenceInputProps, 'id'> & { saving: boolean }): React.JSX.Element {
  const id = useId()
  const valid = preferenceSchema.shape[field.key].safeParse(value).success
  return (
    <Box
      component="fieldset"
      disabled={saving}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <PreferenceHeader
        id={id}
        field={field}
        resetDisabled={saving || value === defaultSettings[field.key]}
        onReset={() => onChange(defaultSettings[field.key])}
      />
      <PreferenceInput id={id} field={field} value={value} onChange={onChange} />
      {!valid && <Text role="alert">Enter a valid value before saving.</Text>}
    </Box>
  )
}

interface JsonDraft {
  text: string
  expectedText: string
}

function JsonActions({
  draft,
  setDraft,
  saving,
  onSave
}: {
  draft: JsonDraft
  setDraft: (draft: JsonDraft) => void
  saving: boolean
  onSave: () => void
}): React.JSX.Element {
  const { reply, request } = useSettings()
  return (
    <Group>
      <Button
        className={buttonClass}
        disabled={saving || draft.text === reply.text || draft.expectedText !== reply.text}
        onClick={onSave}
      >
        Save JSON
      </Button>
      <Button
        className={buttonClass}
        disabled={saving}
        onClick={() =>
          void request({ action: 'read' }).then((next) =>
            setDraft({ text: next.text, expectedText: next.text })
          )
        }
      >
        Reload JSON
      </Button>
    </Group>
  )
}

function JsonEditor({
  draft,
  setDraft,
  saving,
  onSave
}: {
  draft: JsonDraft
  setDraft: (draft: JsonDraft) => void
  saving: boolean
  onSave: () => void
}): React.JSX.Element {
  const { reply } = useSettings()
  return (
    <Stack>
      <Text size="sm">
        Edit the same settings file used by the UI. Omitted settings use application defaults.
      </Text>
      <Textarea
        spellCheck={false}
        label="Settings JSON"
        disabled={saving}
        autosize
        minRows={16}
        maxRows={28}
        styles={{ input: { fontFamily: 'monospace' } }}
        value={draft.text}
        onChange={(event) => setDraft({ ...draft, text: event.currentTarget.value })}
      />
      {draft.expectedText !== reply.text && (
        <Text role="alert">
          The settings file changed. Reload before saving, or copy your edits first.
        </Text>
      )}
      <JsonActions draft={draft} setDraft={setDraft} saving={saving} onSave={onSave} />
    </Stack>
  )
}

function SettingsJson(): React.JSX.Element {
  const { reply, request } = useSettings()
  const [edit, setEdit] = useState<JsonDraft | null>(null)
  const draft =
    edit && edit.text !== edit.expectedText ? edit : { text: reply.text, expectedText: reply.text }
  const [saving, setSaving] = useState(false)
  const save = async (): Promise<void> => {
    setSaving(true)
    const next = await request({ action: 'write', ...draft })
    if (!next.error) setEdit(null)
    setSaving(false)
  }
  return <JsonEditor draft={draft} setDraft={setEdit} saving={saving} onSave={() => void save()} />
}

interface SettingsContentProps {
  initialTab?: 'ui' | 'diagnostics'
  providers: ReactNode
  search: string
  onSearch: (value: string) => void
  onClose: () => void
}

interface PreferenceSectionProps {
  label: string
  fields: PreferenceField[]
  draft: PreferenceDraft
}

function PreferenceSection({ label, fields, draft }: PreferenceSectionProps): React.JSX.Element {
  return (
    <Stack
      component="section"
      aria-label={label}
      gap="lg"
      className="border-t border-foreground-secondary/20 pt-4 first:border-0 first:pt-0"
    >
      <Text component="h3" size="sm" fw={600}>
        {label}
      </Text>
      {fields.map((field) => (
        <PreferenceControl
          key={field.key}
          field={field}
          value={draft.values[field.key]}
          onChange={(value) => draft.change(field.key, value)}
          saving={draft.saving}
        />
      ))}
    </Stack>
  )
}

function PreferenceList({
  search,
  draft
}: {
  search: string
  draft: PreferenceDraft
}): React.JSX.Element {
  const sections = Object.entries(preferenceSections)
    .map(([prefix, label]) => ({
      label,
      fields: fields.filter(
        (field) =>
          (field.section ?? field.key.split('.')[0]) === prefix &&
          `${field.key} ${field.label} ${field.description}`
            .toLowerCase()
            .includes(search.toLowerCase())
      )
    }))
    .filter((section) => section.fields.length > 0)
  return (
    <Stack gap="lg">
      {sections.map((section) => (
        <PreferenceSection key={section.label} {...section} draft={draft} />
      ))}
    </Stack>
  )
}

function PreferencePanel({
  search,
  draft
}: {
  search: string
  draft: PreferenceDraft
}): React.JSX.Element {
  return (
    <Stack>
      <PreferenceList search={search} draft={draft} />
      <Group justify="flex-end">
        <Button
          className={buttonClass}
          disabled={!draft.dirty || !draft.valid || draft.saving}
          loading={draft.saving}
          onClick={() => void draft.save()}
        >
          Save
        </Button>
      </Group>
    </Stack>
  )
}

function SettingsTabList(): React.JSX.Element {
  return (
    <Tabs.List>
      <Tabs.Tab value="ui">Settings</Tabs.Tab>
      <Tabs.Tab value="providers">Providers</Tabs.Tab>
      <Tabs.Tab value="integrations">Integrations</Tabs.Tab>
      <Tabs.Tab value="json">JSON</Tabs.Tab>
      <Tabs.Tab value="diagnostics">Diagnostics</Tabs.Tab>
    </Tabs.List>
  )
}

function SettingsPanels({
  initialTab,
  providers,
  search,
  draft
}: SettingsContentProps & { draft: PreferenceDraft }): React.JSX.Element {
  const [tab, setTab] = useState<string | null>(initialTab ?? 'ui')
  useEffect(() => {
    const open = (): void => setTab('diagnostics')
    window.addEventListener('open-diagnostics-settings', open)
    return () => window.removeEventListener('open-diagnostics-settings', open)
  }, [])
  return (
    <Tabs
      value={tab}
      onChange={setTab}
      classNames={{
        tab: '!text-foreground data-[active]:!border-foreground-secondary',
        list: '!border-foreground-secondary/30'
      }}
    >
      <SettingsTabList />
      <Tabs.Panel value="ui" pt="md">
        <PreferencePanel search={search} draft={draft} />
      </Tabs.Panel>
      <Tabs.Panel value="providers" pt="md">
        {providers}
      </Tabs.Panel>
      <Tabs.Panel value="integrations" pt="md">
        <IntegrationSettings />
      </Tabs.Panel>
      <Tabs.Panel value="json" pt="md">
        <SettingsJson />
      </Tabs.Panel>
      <Tabs.Panel value="diagnostics" pt="md">
        <DiagnosticsContent />
      </Tabs.Panel>
    </Tabs>
  )
}

function SettingsHeader(props: SettingsContentProps): React.JSX.Element {
  const { reply, request } = useSettings()
  return (
    <Stack>
      <Group justify="space-between">
        <Group gap="xs" wrap="nowrap" className="min-w-0 text-foreground-secondary">
          <FileTypeIcon name={reply.path} />
          <Text size="xs" className="break-all text-foreground-secondary">
            {reply.path}
          </Text>
        </Group>
        <Button
          variant="subtle"
          size="xs"
          className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary hover:!text-foreground"
          rightSection={<ArrowSquareOutIcon size={14} aria-hidden />}
          onClick={() => void request({ action: 'openFile' })}
        >
          Open Settings JSON
        </Button>
      </Group>
      {reply.error && <Text role="alert">{reply.error}</Text>}
      <TextInput
        aria-label="Search settings"
        classNames={{
          input:
            '!border-foreground-secondary/40 !bg-background !text-foreground placeholder:!text-foreground-secondary'
        }}
        leftSection={<MagnifyingGlassIcon aria-hidden size={16} />}
        radius="xl"
        placeholder="Search preferences or providers…"
        value={props.search}
        onChange={(event) => props.onSearch(event.currentTarget.value)}
      />
    </Stack>
  )
}

function ResetSavedData(): React.JSX.Element {
  const { request } = useSettings()
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const reset = async (): Promise<void> => {
    setResetting(true)
    setError(null)
    try {
      const reply = await request({ action: 'resetAll' })
      setError(reply.error)
    } catch {
      setError('Could not reset saved data. Please restart Cubit and try again.')
    } finally {
      setResetting(false)
    }
  }
  return (
    <Box component="fieldset" disabled={resetting} className="m-0 border-0 p-0">
      <DeleteConfirmationControl
        label="Reset all saved data"
        confirmLabel="Delete data and restart"
        confirmationText="Are you sure? This permanently deletes all projects, Work Items, conversations, attachments, settings, saved credentials, and window layouts. Active conversations and terminals will stop, and Cubit will restart. Repository files and worktrees are preserved."
        onDelete={() => void reset()}
      />
      {error && <Text role="alert">{error}</Text>}
    </Box>
  )
}

function SettingsBody(props: SettingsContentProps & { draft: PreferenceDraft }): React.JSX.Element {
  return (
    <Stack>
      <SettingsHeader {...props} />
      <SettingsPanels {...props} />
      <ResetSavedData />
    </Stack>
  )
}

interface ConfirmationActionsProps {
  draft: PreferenceDraft
  onCancel: () => void
  onClose: () => void
}

function ConfirmationActions({
  draft,
  onCancel,
  onClose
}: ConfirmationActionsProps): React.JSX.Element {
  return (
    <Group justify="flex-end">
      <Button className={buttonClass} disabled={draft.saving} onClick={onCancel}>
        Cancel
      </Button>
      <Button className={buttonClass} disabled={draft.saving} onClick={onClose}>
        Discard
      </Button>
      <Button
        className={buttonClass}
        disabled={!draft.valid || draft.saving}
        loading={draft.saving}
        onClick={() =>
          void draft.save().then((saved) => {
            if (saved) onClose()
          })
        }
      >
        Save
      </Button>
    </Group>
  )
}

function UnsavedConfirmation({
  opened,
  draft,
  onCancel,
  onClose
}: ConfirmationActionsProps & { opened: boolean }): React.JSX.Element {
  const { reply } = useSettings()
  return (
    <Modal
      opened={opened}
      onClose={onCancel}
      title="Unsaved settings"
      closeOnEscape={!draft.saving}
      closeOnClickOutside={!draft.saving}
      withCloseButton={!draft.saving}
    >
      <Stack>
        <Text>Save your changes before closing settings?</Text>
        {reply.error && <Text role="alert">{reply.error}</Text>}
        <ConfirmationActions draft={draft} onCancel={onCancel} onClose={onClose} />
      </Stack>
    </Modal>
  )
}

export default function SettingsContent(props: SettingsContentProps): React.JSX.Element {
  const draft = usePreferenceDraft()
  const [confirmClose, setConfirmClose] = useState(false)
  const close = (): void => {
    if (draft.saving) return
    if (draft.dirty) setConfirmClose(true)
    else props.onClose()
  }
  return (
    <>
      <Modal
        opened
        onClose={close}
        title="Settings"
        size="xl"
        styles={{ close: { color: 'var(--color-foreground)' } }}
        removeScrollProps={{ removeScrollBar: false }}
      >
        <SettingsBody {...props} draft={draft} />
      </Modal>
      <UnsavedConfirmation
        opened={confirmClose}
        draft={draft}
        onCancel={() => setConfirmClose(false)}
        onClose={props.onClose}
      />
    </>
  )
}
