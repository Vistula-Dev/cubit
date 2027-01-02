import { Button, Checkbox, Stack, Text, Textarea } from '@mantine/core'
import { useState, type FormEvent, type ReactNode } from 'react'
import type { IdeaSource } from '../../../../../shared/ideas/ideas'
import { buttonClass, checkboxClasses, inputClasses } from '../../controlClasses'
import { findSourceMessage } from '../answerEditorModel'
import { SourceLinks } from '../IdeaSources'
import type { IdeaWorkspaceProps } from '../ideaViewProps'
import type { MessageEvidence } from './ideaMessageContext'

export interface RecordFormProps extends Pick<
  IdeaWorkspaceProps,
  'idea' | 'state' | 'conversations'
> {
  evidence: MessageEvidence
  onSource: (source: IdeaSource) => void
  onSaved: () => void
}

/** The text to record, whose message it is, and a link to that message. */
function RecordForm({
  label,
  submit,
  proposal,
  children,
  idea,
  conversations,
  evidence: { source, passage },
  onSource,
  onSubmit
}: Omit<RecordFormProps, 'state' | 'onSaved'> & {
  label: string
  submit: string
  /** What recording means when the agent wrote the message. */
  proposal: string
  children?: ReactNode
  onSubmit: (data: FormData) => Promise<void>
}): React.JSX.Element {
  const [saving, setSaving] = useState(false)
  const message = findSourceMessage(source, conversations)
  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setSaving(true)
    await onSubmit(new FormData(event.currentTarget))
    setSaving(false)
  }
  return (
    <form onSubmit={(event) => void save(event)}>
      <Stack gap="sm">
        <Text size="sm">{message?.role === 'user' ? 'From your own message.' : proposal}</Text>
        <Textarea
          classNames={inputClasses}
          name="text"
          label={label}
          defaultValue={passage ?? message?.content}
          required
          autosize
          minRows={3}
          maxRows={12}
          data-autofocus
        />
        {children}
        <div>
          <Text size="sm">Source message</Text>
          <SourceLinks sources={[source]} conversations={conversations} onSource={onSource} />
        </div>
        <Button className={buttonClass} type="submit" disabled={idea.archived} loading={saving}>
          {submit}
        </Button>
      </Stack>
    </form>
  )
}

/** Adopts a decision from a message once the user confirms its text. */
export function RecordDecisionForm({
  state,
  onSaved,
  ...props
}: RecordFormProps): React.JSX.Element {
  const { idea, evidence } = props
  return (
    <RecordForm
      {...props}
      label="Decision"
      submit="Record decision"
      proposal="Proposed by the agent. It becomes your decision only when you record it."
      onSubmit={async (data) => {
        const saved = await state.request({
          action: 'recordDecision',
          ideaId: idea.id,
          text: String(data.get('text')),
          sources: [evidence.source],
          passage: evidence.passage
        })
        if (saved) onSaved()
      }}
    />
  )
}

/** Saves a finding from a message without adopting it. */
export function SaveFindingForm({ state, onSaved, ...props }: RecordFormProps): React.JSX.Element {
  const { idea, evidence } = props
  return (
    <RecordForm
      {...props}
      label="Proposed finding"
      submit="Save finding"
      proposal="From a message of the agent. Adopt it as a decision only when you agree with it."
      onSubmit={async (data) => {
        const saved = await state.request({
          action: 'propose',
          ideaId: idea.id,
          text: String(data.get('text')),
          sources: [evidence.source],
          passage: evidence.passage
        })
        if (saved) onSaved()
      }}
    />
  )
}

/** Adds an open question from a message. */
export function TrackQuestionForm({
  state,
  onSaved,
  ...props
}: RecordFormProps): React.JSX.Element {
  const { idea, evidence } = props
  return (
    <RecordForm
      {...props}
      label="Question"
      submit="Track question"
      proposal="From a message of the agent."
      onSubmit={async (data) => {
        const saved = await state.request({
          action: 'addQuestion',
          ideaId: idea.id,
          text: String(data.get('text')),
          blocking: data.has('blocking'),
          sources: [evidence.source],
          passage: evidence.passage
        })
        if (saved) onSaved()
      }}
    >
      <Checkbox classNames={checkboxClasses} label="Blocks specification review" name="blocking" />
    </RecordForm>
  )
}
