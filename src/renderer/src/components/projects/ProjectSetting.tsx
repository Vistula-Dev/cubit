import { Group, Text, UnstyledButton } from '@mantine/core'
import { useId, useState } from 'react'
import {
  effectivePreference,
  type OverridablePreferenceKey
} from '../../../../shared/projectOverrides'
import type { Project } from '../../../../shared/projects'
import { FieldHeader } from '../FieldHeader'
import { StageModelPreference } from '../settings/PreferenceControl'
import { preferenceFields } from '../settings/preferenceFields'
import { useSettings } from '../workbench/useSettings'

interface ProjectSettingProps {
  project: Project
  settingKey: OverridablePreferenceKey
}

function SettingSource({
  name,
  own,
  onReset
}: {
  name: string
  own: boolean
  onReset: () => void
}): React.JSX.Element {
  return (
    <Group gap="xs">
      <Text size="xs" className="!text-foreground-secondary">
        {own ? `Only for ${name}` : 'Same as in Settings'}
      </Text>
      {own && (
        <UnstyledButton className="!text-xs !text-foreground underline" onClick={onReset}>
          Use the value from Settings
        </UnstyledButton>
      )}
    </Group>
  )
}

export function ProjectSetting({ project, settingKey }: ProjectSettingProps): React.JSX.Element {
  const id = useId()
  const { reply } = useSettings()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const field = preferenceFields.find(({ key }) => key === settingKey)!
  const value = effectivePreference(reply.settings, project, settingKey)
  const own = project.overrides[settingKey] !== undefined
  const save = async (override: { value: typeof value } | null): Promise<void> => {
    setSaving(true)
    const result = await window.api.projects
      .request({ action: 'setOverride', projectId: project.id, key: settingKey, override })
      .catch(() => ({
        ok: false as const,
        error: 'The Project setting could not be saved. Try again.'
      }))
    setError(result.ok ? null : result.error)
    setSaving(false)
  }
  return (
    <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <FieldHeader
        id={id}
        label={field.label}
        description={field.description}
        resetLabel="Use the review or implementation model"
        resetDisabled={own && value === null}
        onReset={() => void save({ value: null })}
      />
      <StageModelPreference
        id={id}
        value={value}
        onChange={(next) => void save({ value: next })}
        onReselect={own ? undefined : () => void save({ value })}
      />
      <SettingSource name={project.name} own={own} onReset={() => void save(null)} />
      {error && (
        <Text role="alert" size="sm" className="!text-foreground">
          {error}
        </Text>
      )}
    </fieldset>
  )
}
