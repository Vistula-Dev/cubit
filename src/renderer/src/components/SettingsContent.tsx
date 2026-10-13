import {
  Button,
  Group,
  NumberInput,
  Select,
  Stack,
  Switch,
  Tabs,
  Text,
  Textarea,
  TextInput
} from '@mantine/core'
import { useState, type ReactNode } from 'react'
import { z } from 'zod'
import {
  defaultSettings,
  preferenceSchema,
  type PreferenceKey,
  type Preferences
} from '../../../shared/settings'
import { providerNames } from '../../../shared/providers'
import { useSettings } from '../utils/useSettings'

interface PreferenceField {
  key: PreferenceKey
  label: string
  description: string
  step?: number
}
const fields: PreferenceField[] = [
  {
    key: 'appearance.fontFamily',
    label: 'UI font family',
    description: 'Font family or comma-separated fallback list.'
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
    description: 'A monospace font is recommended.'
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

interface PreferenceInputProps {
  field: PreferenceField
  value: Preferences[PreferenceKey]
  onChange: (value: Preferences[PreferenceKey]) => void
}

function BooleanPreference({ field, value, onChange }: PreferenceInputProps): React.JSX.Element {
  return (
    <Switch
      label={field.label}
      description={field.description}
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

function PreferenceInput({ field, value, onChange }: PreferenceInputProps): React.JSX.Element {
  const props = { label: field.label, description: field.description }
  const constraints = z.toJSONSchema(preferenceSchema.shape[field.key])
  if (typeof value === 'boolean')
    return <BooleanPreference field={field} value={value} onChange={onChange} />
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
  if (field.key === 'conversation.defaultProvider')
    return (
      <Select
        {...props}
        data={Object.entries(providerNames).map(([value, label]) => ({ value, label }))}
        value={value}
        onChange={(next) => {
          if (next) onChange(next)
        }}
      />
    )
  return (
    <TextInput {...props} value={value} onChange={(event) => onChange(event.currentTarget.value)} />
  )
}

function PreferenceControl({ field }: { field: PreferenceField }): React.JSX.Element {
  const { reply, request } = useSettings()
  const [value, setValue] = useState(reply.settings[field.key])
  const [saving, setSaving] = useState(false)
  const save = async (next: Preferences[PreferenceKey]): Promise<void> => {
    setSaving(true)
    await request({ action: 'patch', patch: { [field.key]: next } })
    setSaving(false)
  }
  const valid = preferenceSchema.shape[field.key].safeParse(value).success
  return (
    <Stack gap="xs" className="border-b border-foreground-secondary/20 pb-4">
      <PreferenceInput field={field} value={value} onChange={setValue} />
      <Text size="xs" className="text-foreground-secondary">
        {field.key}
      </Text>
      <Group>
        <Button
          className={buttonClass}
          disabled={saving || !valid || value === reply.settings[field.key]}
          onClick={() => void save(value)}
          size="xs"
        >
          Save
        </Button>
        <Button
          className={buttonClass}
          disabled={saving || reply.settings[field.key] === defaultSettings[field.key]}
          onClick={() => void save(defaultSettings[field.key])}
          size="xs"
        >
          Reset to default
        </Button>
      </Group>
      {!valid && <Text role="alert">Enter a valid value before saving.</Text>}
    </Stack>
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
        label="Settings JSON"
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
  providers: ReactNode
  search: string
  onSearch: (value: string) => void
}

function SettingsPanels({ providers, search }: SettingsContentProps): React.JSX.Element {
  const { reply } = useSettings()
  const matches = fields.filter((field) =>
    `${field.key} ${field.label} ${field.description}`.toLowerCase().includes(search.toLowerCase())
  )
  return (
    <Tabs
      defaultValue="ui"
      classNames={{
        tab: '!text-foreground data-[active]:!border-foreground-secondary',
        list: '!border-foreground-secondary/30'
      }}
    >
      <Tabs.List>
        <Tabs.Tab value="ui">Settings</Tabs.Tab>
        <Tabs.Tab value="providers">Providers</Tabs.Tab>
        <Tabs.Tab value="json">JSON</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="ui" pt="md">
        <Stack>
          {matches.map((field) => (
            <PreferenceControl
              key={`${field.key}:${JSON.stringify(reply.settings[field.key])}`}
              field={field}
            />
          ))}
        </Stack>
      </Tabs.Panel>
      <Tabs.Panel value="providers" pt="md">
        {providers}
      </Tabs.Panel>
      <Tabs.Panel value="json" pt="md">
        <SettingsJson />
      </Tabs.Panel>
    </Tabs>
  )
}

export default function SettingsContent(props: SettingsContentProps): React.JSX.Element {
  const { reply, request } = useSettings()
  return (
    <Stack>
      <Group justify="space-between">
        <Text size="xs" className="break-all text-foreground-secondary">
          {reply.path}
        </Text>
        <Button className={buttonClass} onClick={() => void request({ action: 'openFile' })}>
          Open Settings JSON
        </Button>
      </Group>
      {reply.error && <Text role="alert">{reply.error}</Text>}
      <TextInput
        label="Search settings"
        placeholder="Search preferences or providers…"
        value={props.search}
        onChange={(event) => props.onSearch(event.currentTarget.value)}
      />
      <SettingsPanels {...props} />
    </Stack>
  )
}
