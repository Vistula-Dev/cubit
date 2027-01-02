import type { ConversationModelTarget } from '../../../../shared/modelTargets'
import { FieldAction, FieldHeader } from '../FieldHeader'
import { usePlaceTarget } from '../navigation/usePlaceTarget'
import { SettingSwitch } from '../SettingSwitch'
import { FontPreference } from './FontPreference'
import { ModelTargetSelect } from '../modelTargets/ModelTargetSelect'
import { useModelTargets } from '../modelTargets/useModelTargets'
import { Box, NumberInput, Select, Text, TextInput } from '@mantine/core'
import { BracketsCurlyIcon } from '@phosphor-icons/react'
import { useId, type ReactNode, type Ref } from 'react'
import { z } from 'zod'
import {
  defaultSettings,
  preferenceSchema,
  type PreferenceKey,
  type Preferences
} from '../../../../shared/settings'
import { providerNames } from '../../../../shared/providers'
import { preferenceFields, type PreferenceField } from './preferenceFields'

interface PreferenceInputProps {
  id: string
  field: PreferenceField
  value: Preferences[PreferenceKey]
  onChange: (value: Preferences[PreferenceKey]) => void
}

export function StageModelPreference({
  onReselect,
  id,
  value,
  onChange
}: {
  id: string
  onReselect?: () => void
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
      onReselect={onReselect}
    />
  )
}

const modelTargetPreferenceKeys = new Set<PreferenceKey>([
  'implementation.target',
  'planning.estimateTarget',
  'planning.planningTarget',
  'review.target',
  'git.commitMessageTarget',
  'git.pullRequestSummaryTarget',
  'ideas.discussionTarget',
  'ideas.discoveryTarget',
  'ideas.specificationTarget',
  'ideas.breakdownTarget'
])

const constraintsByKey = Object.fromEntries(
  preferenceFields.map(({ key }) => [key, z.toJSONSchema(preferenceSchema.shape[key])])
)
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
  if (modelTargetPreferenceKeys.has(field.key))
    return (
      <StageModelPreference
        id={id}
        value={typeof value === 'object' ? value : null}
        onChange={onChange}
      />
    )
  const props = { id, 'aria-label': field.label }
  const constraints = constraintsByKey[field.key]
  if (constraints.type === 'boolean' || typeof value === 'boolean')
    return (
      <SettingSwitch id={id} label={field.label} checked={value === true} onChange={onChange} />
    )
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

export function PreferenceFieldset({
  saving,
  error,
  children,
  ref
}: {
  saving: boolean
  error?: string | null
  children: ReactNode
  ref?: Ref<HTMLFieldSetElement>
}): React.JSX.Element {
  return (
    <Box
      component="fieldset"
      ref={ref}
      disabled={saving}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      {children}
      {error && <Text role="alert">{error}</Text>}
    </Box>
  )
}

export function PreferenceControl({
  field,
  value,
  onChange,
  saving
}: Omit<PreferenceInputProps, 'id'> & { saving: boolean }): React.JSX.Element {
  const id = useId()
  const target = usePlaceTarget<HTMLFieldSetElement>({ kind: 'setting', key: field.key })
  const valid = preferenceSchema.shape[field.key].safeParse(value).success
  return (
    <PreferenceFieldset
      ref={target}
      saving={saving}
      error={valid ? null : 'Enter a valid value before saving.'}
    >
      <PreferenceHeader
        id={id}
        field={field}
        resetDisabled={saving || value === defaultSettings[field.key]}
        onReset={() => onChange(defaultSettings[field.key])}
      />
      <PreferenceInput id={id} field={field} value={value} onChange={onChange} />
    </PreferenceFieldset>
  )
}
