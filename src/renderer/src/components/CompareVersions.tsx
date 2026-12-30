import {
  Button,
  ColorSwatch,
  Divider,
  Group,
  Radio,
  Stack,
  Text,
  Textarea,
  TextInput
} from '@mantine/core'
import { Fragment, useState } from 'react'
import type { JsonValue } from '../../../shared/drafts'
import { sameValue } from '../../../shared/sameValue'
import { AssistantMarkdown } from './AssistantMarkdown'
import { DialogFrame } from './ConfirmationModal'
import { buttonClass, inputClasses, secondaryClass } from './controlClasses'
import { ComparisonLegend } from './ideas/ChangedText'
import { RichTextEditor } from './richTextEditor/RichTextEditor'
import { TextComparison } from './workbench/DraftChanges'

export interface ComparedFieldDefinition {
  label: string
  /** How the text is written. Only text can be combined. */
  text?: 'line' | 'plain' | 'rich'
  /** The value is a color, which is shown as a swatch. */
  color?: boolean
  /** Shows a value that is not text. */
  format?: (value: JsonValue) => string
}

export interface ComparedField extends ComparedFieldDefinition {
  key: string
  mine: JsonValue
  other: JsonValue
}

/** A drafted field that nobody else changed. */
export interface IncludedField extends ComparedFieldDefinition {
  value: JsonValue
}

export type FieldValues = Record<string, JsonValue>

interface CompareVersionsProps {
  /** The edited record. */
  name: string
  /** Where the other version is, such as "Saved in Cubit", "ClickUp" or a file name. */
  otherName: string
  /** The verb of the final button. */
  confirmLabel: string
  /** The caller passes the latest other version while the dialog is open. */
  fields: ComparedField[]
  /** Other edited fields, which are saved along without a question. */
  included?: IncludedField[]
  /** Gets the chosen values and the other version they were compared with. */
  onConfirm: (values: FieldValues, compared: FieldValues) => Promise<string | null>
  onCancel: () => void
}

interface FieldAnswer {
  choice: 'mine' | 'other' | 'combine'
  combined: string
}

const joiners = { line: ' ', plain: '\n', rich: '' }

/** Starts with both texts, so that combining loses nothing the user does not remove. */
function bothTexts({ mine, other, text }: ComparedField): string {
  return text ? [mine, other].filter(Boolean).join(joiners[text]) : ''
}

function chosenValue(field: ComparedField, { choice, combined }: FieldAnswer): JsonValue {
  return choice === 'combine' ? combined : field[choice]
}

function readable({ format }: ComparedFieldDefinition, value: JsonValue): string {
  return format ? format(value) : String(value)
}

function CombinedInput({
  field,
  value,
  onChange
}: {
  field: ComparedField
  value: string
  onChange: (value: string) => void
}): React.JSX.Element {
  const label = `Combined ${field.label.toLowerCase()}`
  if (field.text === 'rich')
    return <RichTextEditor label={label} description={value} onDescriptionChange={onChange} />
  const props = {
    label,
    value,
    classNames: inputClasses,
    onChange: (event: { currentTarget: { value: string } }) => onChange(event.currentTarget.value)
  }
  return field.text === 'line' ? (
    <TextInput {...props} />
  ) : (
    <Textarea {...props} autosize minRows={3} maxRows={12} />
  )
}

function FieldValue({
  field,
  value
}: {
  field: ComparedFieldDefinition
  value: JsonValue
}): React.JSX.Element {
  const text = readable(field, value)
  if (field.color) return <ColorSwatch color={text} aria-label={text} size={24} />
  return field.text === 'rich' && text ? (
    <AssistantMarkdown content={text} />
  ) : (
    <Text className="whitespace-pre-wrap [overflow-wrap:anywhere]">{text || 'Empty'}</Text>
  )
}

function FieldResult({
  field,
  heading,
  value
}: {
  field: ComparedFieldDefinition
  heading: string
  value: JsonValue
}): React.JSX.Element {
  return (
    <section aria-label={`Resulting ${field.label.toLowerCase()}`} className="min-w-0">
      <Text size="sm" className="!text-foreground-secondary">
        {heading}
      </Text>
      <div className="max-h-60 overflow-auto rounded-md bg-background-secondary p-2">
        <FieldValue field={field} value={value} />
      </div>
    </section>
  )
}

function ColorComparison({
  field,
  otherName
}: {
  field: ComparedField
  otherName: string
}): React.JSX.Element {
  return (
    <section aria-label={field.label} className="min-w-0">
      <Text fw={600}>{field.label}</Text>
      <div className="grid grid-cols-2 gap-4">
        {[
          { label: otherName, value: field.other },
          { label: 'Your draft', value: field.mine }
        ].map(({ label, value }) => (
          <div key={label}>
            <Text size="sm" className="!text-foreground-secondary">
              {label}
            </Text>
            <FieldValue field={field} value={value} />
          </div>
        ))}
      </div>
    </section>
  )
}

function FieldVersions({
  field,
  otherName
}: {
  field: ComparedField
  otherName: string
}): React.JSX.Element {
  if (field.color) return <ColorComparison field={field} otherName={otherName} />
  return (
    <TextComparison
      label={field.label}
      labels={[otherName, 'Your draft']}
      text={{
        saved: readable(field, field.other),
        edited: readable(field, field.mine),
        html: field.text === 'rich'
      }}
    />
  )
}

function ChoiceOptions({
  field,
  choice,
  disabled,
  onChoose
}: {
  field: ComparedField
  choice: FieldAnswer['choice'] | undefined
  disabled: boolean
  onChoose: (choice: FieldAnswer['choice']) => void
}): React.JSX.Element {
  const options = [
    { value: 'mine', label: 'Keep mine' },
    { value: 'other', label: 'Use the other version' },
    ...(field.text ? [{ value: 'combine', label: 'Combine' }] : [])
  ]
  return (
    <Radio.Group
      aria-label={`${field.label} version`}
      value={choice ?? null}
      onChange={(value) => onChoose(value as FieldAnswer['choice'])}
    >
      <Group gap="md">
        {options.map((option) => (
          <Radio
            key={option.value}
            {...option}
            disabled={disabled}
            color="var(--color-foreground)"
            iconColor="var(--color-background)"
          />
        ))}
      </Group>
    </Radio.Group>
  )
}

function FieldChoice({
  field,
  otherName,
  answer,
  disabled,
  onAnswer
}: {
  field: ComparedField
  otherName: string
  answer: FieldAnswer | undefined
  disabled: boolean
  onAnswer: (answer: FieldAnswer) => void
}): React.JSX.Element {
  return (
    <Stack gap="xs" className="@container min-w-0">
      <FieldVersions field={field} otherName={otherName} />
      <ChoiceOptions
        field={field}
        choice={answer?.choice}
        disabled={disabled}
        onChoose={(choice) => onAnswer({ choice, combined: answer?.combined || bothTexts(field) })}
      />
      {answer?.choice === 'combine' && (
        <CombinedInput
          field={field}
          value={answer.combined}
          onChange={(combined) => onAnswer({ ...answer, combined })}
        />
      )}
      {answer && <FieldResult field={field} heading="Result" value={chosenValue(field, answer)} />}
    </Stack>
  )
}

function IncludedFields({ fields }: { fields: IncludedField[] }): React.JSX.Element | null {
  if (!fields.length) return null
  return (
    <>
      <Divider className="!border-foreground-secondary/20" />
      <Text fw={600}>Also in your draft</Text>
      {fields.map((field) => (
        <FieldResult key={field.label} field={field} heading={field.label} value={field.value} />
      ))}
    </>
  )
}

function ComparisonActions({
  confirmLabel,
  answered,
  working,
  onConfirm,
  onCancel
}: Pick<CompareVersionsProps, 'confirmLabel' | 'onCancel'> & {
  answered: boolean
  working: boolean
  onConfirm: () => void
}): React.JSX.Element {
  return (
    <Group justify="flex-end">
      <Button className={secondaryClass} disabled={working} onClick={onCancel}>
        Cancel
      </Button>
      <Button className={buttonClass} disabled={!answered} loading={working} onClick={onConfirm}>
        {confirmLabel}
      </Button>
    </Group>
  )
}

function valuesOf(fields: ComparedField[], read: (field: ComparedField) => JsonValue): FieldValues {
  return Object.fromEntries(fields.map((field) => [field.key, read(field)]))
}

/** Whether a field got another version after the dialog first showed it. */
function useNewerVersion(fields: ComparedField[]): boolean {
  const [shown, setShown] = useState<FieldValues>({})
  const added = fields.filter(({ key }) => !(key in shown))
  if (added.length) setShown({ ...shown, ...valuesOf(added, ({ other }) => other) })
  return fields.some(({ key, other }) => key in shown && !sameValue(shown[key], other))
}

function useConfirmation({
  fields,
  onConfirm
}: Pick<CompareVersionsProps, 'fields' | 'onConfirm'>): {
  answers: Record<string, FieldAnswer>
  answer: (key: string, answer: FieldAnswer) => void
  answered: boolean
  working: boolean
  error: string | null
  confirm: () => Promise<void>
} {
  const [answers, setAnswers] = useState<Record<string, FieldAnswer>>({})
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = async (): Promise<void> => {
    setWorking(true)
    setError(null)
    const failure = await onConfirm(
      valuesOf(fields, (field) => chosenValue(field, answers[field.key])),
      valuesOf(fields, ({ other }) => other)
    ).catch(() => 'The changes could not be saved.')
    setWorking(false)
    setError(failure)
  }
  return {
    answers,
    answer: (key, answer) => setAnswers((current) => ({ ...current, [key]: answer })),
    answered: fields.every(({ key }) => answers[key]),
    working,
    error,
    confirm
  }
}

/**
 * Shows a draft next to a newer version of the same record and lets the user decide each field.
 * It writes nothing itself: the caller does, after the final button.
 */
export function CompareVersions({
  name,
  otherName,
  confirmLabel,
  fields,
  included = [],
  onConfirm,
  onCancel
}: CompareVersionsProps): React.JSX.Element {
  const { answers, answer, answered, working, error, confirm } = useConfirmation({
    fields,
    onConfirm
  })
  const newer = useNewerVersion(fields)
  return (
    <DialogFrame title="Compare versions" size="xl" onClose={onCancel} locked={working}>
      <Stack>
        <Text className="[overflow-wrap:anywhere]">
          “{name}” changed while you were editing it. Choose what to keep.
        </Text>
        <ComparisonLegend />
        {newer && (
          <Text role="status" className="rounded-md bg-background-secondary p-2">
            The other version changed again and is shown now. Your draft and choices are kept.
          </Text>
        )}
        {fields.map((field) => (
          <Fragment key={field.key}>
            <Divider className="!border-foreground-secondary/20" />
            <FieldChoice
              field={field}
              otherName={otherName}
              answer={answers[field.key]}
              disabled={working}
              onAnswer={(next) => answer(field.key, next)}
            />
          </Fragment>
        ))}
        <IncludedFields fields={included} />
        {error && <Text role="alert">{error}</Text>}
        <ComparisonActions
          confirmLabel={confirmLabel}
          answered={answered}
          working={working}
          onConfirm={() => void confirm()}
          onCancel={onCancel}
        />
      </Stack>
    </DialogFrame>
  )
}
