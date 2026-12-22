import { FieldAction, FieldHeader } from '../FieldHeader'
import { FontPreference } from './FontPreference'
import { ModelTargetSelect } from '../modelTargets/ModelTargetSelect'
import { useModelTargets } from '../modelTargets/useModelTargets'
import type { ConversationModelTarget } from '../../../../shared/conversations'
import { Box, NumberInput, Select, Switch, Text, TextInput } from '@mantine/core'
import { BracketsCurlyIcon } from '@phosphor-icons/react'
import { useId } from 'react'
import { z } from 'zod'
import {
  defaultSettings,
  preferenceSchema,
  type PreferenceKey,
  type Preferences
} from '../../../../shared/settings'
import { providerNames } from '../../../../shared/providers'
import type { PreferenceField } from '../../models/preferenceFields'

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

export function PreferenceControl({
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
