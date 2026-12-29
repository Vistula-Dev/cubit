import { DiagnosticsContent } from '../diagnostics/DiagnosticsContent'
import type { ProviderStatus } from '../../../../shared/providers'
import { replyError } from '../../../../shared/actionReply'
import { IntegrationSettings } from '../../integrations/IntegrationSettings'
import { Box, Button, Divider, Group, Modal, Stack, Tabs, Text, TextInput } from '@mantine/core'
import { ArrowSquareOutIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useEffect, useState, type ReactNode } from 'react'
import { usePlaceRequest } from '../navigation/placeContext'
import { useSettings } from '../workbench/useSettings'
import { FileTypeIcon } from '../FileViewerRow'
import { DeleteConfirmationControl } from '../DeleteConfirmationControl'
import { usePreferenceDraft, type PreferenceDraft } from './usePreferenceDraft'
import { PreferenceControl } from './PreferenceControl'
import { preferenceFields, type PreferenceField } from './preferenceFields'
import { RecommendedModelsAction } from './RecommendedModelsAction'
import { SettingsJson, type JsonDraft, settingsButtonClass as buttonClass } from './SettingsJson'

type PreferenceCategory = 'general' | 'appearance' | 'agents' | 'terminal'
type SettingsTab =
  PreferenceCategory | 'providers' | 'updates' | 'integrations' | 'json' | 'diagnostics'

/** Sidebar categories, each listing its preference sections keyed by field prefix. */
const preferenceCategories: {
  value: PreferenceCategory
  label: string
  sections: Record<string, string>
}[] = [
  {
    value: 'general',
    label: 'General',
    sections: { projects: 'Projects', github: 'GitHub', workItem: 'Work Items', search: 'Search' }
  },
  {
    value: 'appearance',
    label: 'Appearance',
    sections: { appearance: 'Interface', fonts: 'Fonts', sidebar: 'Sidebar' }
  },
  {
    value: 'agents',
    label: 'Agents',
    sections: {
      agents: 'Runs',
      conversation: 'Conversations',
      planning: 'Planning',
      implementation: 'Implementation',
      review: 'Review',
      git: 'Git',
      ideas: 'Ideas'
    }
  },
  { value: 'terminal', label: 'Terminal', sections: { terminal: 'Terminal' } }
]

/** The section with the field, which is the prefix of its key unless the field names another. */
function sectionOf({ key, section }: PreferenceField): string {
  return section ?? key.split('.')[0]
}

function categoryOf(key: PreferenceField['key']): PreferenceCategory | undefined {
  const field = preferenceFields.find((field) => field.key === key)
  return field && preferenceCategories.find(({ sections }) => sectionOf(field) in sections)?.value
}

const otherTabs: { value: SettingsTab; label: string }[] = [
  { value: 'providers', label: 'Providers' },
  { value: 'updates', label: 'Updates' },
  { value: 'integrations', label: 'Integrations' },
  { value: 'json', label: 'JSON' },
  { value: 'diagnostics', label: 'Diagnostics' }
]

interface SettingsContentProps {
  initialTab?: 'general' | 'diagnostics'
  providers: ReactNode
  updates: ReactNode
  statuses: ProviderStatus[]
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
  category,
  search,
  draft
}: {
  category?: PreferenceCategory
  search: string
  draft: PreferenceDraft
}): React.JSX.Element {
  // A search looks through every category so matches are never hidden behind another tab.
  const sections = preferenceCategories
    .filter((entry) => search || entry.value === category)
    .flatMap((entry) => Object.entries(entry.sections))
    .map(([prefix, label]) => ({
      label,
      fields: preferenceFields.filter(
        (field) =>
          sectionOf(field) === prefix &&
          `${field.key} ${field.label} ${field.description}`
            .toLowerCase()
            .includes(search.toLowerCase())
      )
    }))
    .filter((section) => section.fields.length > 0)
  if (!sections.length) return <Text size="sm">No matching preferences.</Text>
  return (
    <Stack gap="lg">
      {sections.map((section) => (
        <PreferenceSection key={section.label} {...section} draft={draft} />
      ))}
    </Stack>
  )
}

function PreferencePanel({
  category,
  search,
  draft,
  statuses
}: {
  category?: PreferenceCategory
  search: string
  draft: PreferenceDraft
  statuses: ProviderStatus[]
}): React.JSX.Element {
  return (
    <Stack>
      {category === 'agents' && !search && (
        <RecommendedModelsAction statuses={statuses} draft={draft} />
      )}
      <PreferenceList category={category} search={search} draft={draft} />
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
      {preferenceCategories.map(({ value, label }) => (
        <Tabs.Tab key={value} value={value}>
          {label}
        </Tabs.Tab>
      ))}
      <Divider my="xs" className="!border-foreground-secondary/30" />
      {otherTabs.map(({ value, label }) => (
        <Tabs.Tab key={value} value={value}>
          {label}
        </Tabs.Tab>
      ))}
    </Tabs.List>
  )
}

function useSelectedTab(
  initialTab: SettingsContentProps['initialTab'],
  onSearch: SettingsContentProps['onSearch']
): { value: string; onChange: (next: string | null) => void } {
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? 'general')
  const select = (next: string | null): void => {
    if (next) {
      onSearch('')
      setTab(next as SettingsTab)
    }
  }
  useEffect(() => {
    const open = (): void => {
      onSearch('')
      setTab('diagnostics')
    }
    window.addEventListener('open-diagnostics-settings', open)
    return () => window.removeEventListener('open-diagnostics-settings', open)
  }, [onSearch])
  const place = usePlaceRequest(({ kind }) => kind === 'setting')?.place
  const category = place?.kind === 'setting' ? categoryOf(place.key) : undefined
  if (category && category !== tab) setTab(category)
  useEffect(() => {
    if (category) onSearch('')
  }, [category, onSearch])
  return { value: tab, onChange: select }
}

function SettingsPanels({
  initialTab,
  onSearch,
  providers,
  updates,
  search,
  draft,
  statuses
}: SettingsContentProps & { draft: PreferenceDraft }): React.JSX.Element {
  // Inactive panels unmount, so their unsaved edits are kept here.
  const [edit, setEdit] = useState<JsonDraft | null>(null)
  const [clickUpToken, setClickUpToken] = useState('')
  const tab = useSelectedTab(initialTab, onSearch)
  return (
    <Tabs
      orientation="vertical"
      keepMounted={false}
      value={search ? null : tab.value}
      onChange={tab.onChange}
      classNames={{
        tab: '!justify-start !text-foreground data-[active]:!border-foreground-secondary',
        list: '!border-foreground-secondary/30',
        panel: 'min-w-0 pl-4'
      }}
    >
      <SettingsTabList />
      {search && (
        <Box role="region" aria-label="Search results" className="min-w-0 grow pl-4">
          <PreferencePanel search={search} draft={draft} statuses={statuses} />
          {providers}
        </Box>
      )}
      {preferenceCategories.map(({ value }) => (
        <Tabs.Panel key={value} value={value}>
          <PreferencePanel category={value} search={search} draft={draft} statuses={statuses} />
        </Tabs.Panel>
      ))}
      <Tabs.Panel value="providers">{providers}</Tabs.Panel>
      <Tabs.Panel value="updates">{updates}</Tabs.Panel>
      <Tabs.Panel value="integrations">
        <IntegrationSettings clickUpToken={clickUpToken} setClickUpToken={setClickUpToken} />
      </Tabs.Panel>
      <Tabs.Panel value="json">
        <SettingsJson edit={edit} setEdit={setEdit} />
      </Tabs.Panel>
      <Tabs.Panel value="diagnostics">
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
      {!reply.ok && <Text role="alert">{reply.error}</Text>}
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
    return await (async () => {
      const reply = await request({ action: 'resetAll' })
      setError(replyError(reply))
    })().finally(() => {
      setResetting(false)
    })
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
        {!reply.ok && <Text role="alert">{reply.error}</Text>}
        <ConfirmationActions draft={draft} onCancel={onCancel} onClose={onClose} />
      </Stack>
    </Modal>
  )
}

export function SettingsContent(props: SettingsContentProps): React.JSX.Element {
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
