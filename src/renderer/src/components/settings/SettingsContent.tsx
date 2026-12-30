import { DiagnosticsContent } from '../diagnostics/DiagnosticsContent'
import type { ProviderStatus } from '../../../../shared/providers'
import { IntegrationSettings } from '../../integrations/IntegrationSettings'
import { Box, Button, Anchor, Group, Modal, Stack, Tabs, Text, TextInput } from '@mantine/core'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useEffect, useState, type ReactNode } from 'react'
import { useOpenPlace, usePlaceRequest } from '../navigation/placeContext'
import { useSettings } from '../workbench/useSettings'
import { usePreferenceDraft, type PreferenceDraft } from './usePreferenceDraft'
import { PreferenceControl } from './PreferenceControl'
import { preferenceFields, type PreferenceField } from './preferenceFields'
import { RecommendedModelsAction } from './RecommendedModelsAction'
import { type JsonDraft, settingsButtonClass as buttonClass } from './SettingsJson'

import {
  categoryOf,
  preferenceCategories,
  sectionOf,
  type PreferenceCategory,
  type SettingsTab
} from './settingsSections'
import { SettingsSectionList } from './SettingsSectionList'
import { AdvancedSection } from './AdvancedSection'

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

function GitModelLink(): React.JSX.Element {
  const openPlace = useOpenPlace()
  return (
    <Anchor
      component="button"
      type="button"
      size="sm"
      underline="always"
      className="self-start !text-foreground"
      onClick={() => void openPlace({ kind: 'setting', key: 'git.commitMessageTarget' })}
    >
      Commit message and pull request summary models in Agents
    </Anchor>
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
      {category === 'github' && <GitModelLink />}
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
      <SettingsSectionList />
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
      <Tabs.Panel value="advanced">
        <AdvancedSection edit={edit} setEdit={setEdit} />
      </Tabs.Panel>
      <Tabs.Panel value="diagnostics">
        <DiagnosticsContent />
      </Tabs.Panel>
    </Tabs>
  )
}

function SettingsHeader(props: SettingsContentProps): React.JSX.Element {
  const { reply } = useSettings()
  return (
    <Stack>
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

function SettingsBody(props: SettingsContentProps & { draft: PreferenceDraft }): React.JSX.Element {
  return (
    <Stack>
      <SettingsHeader {...props} />
      <SettingsPanels {...props} />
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
