import { Button, Modal, Select, Stack, Text, Textarea } from '@mantine/core'
import { useState } from 'react'
import type { IdeaDiscussionState } from './useIdeaDiscussion'
import type { IdeaSource } from '../../../../shared/ideas/ideas'
import { ideaSourceKey } from '../../../../shared/ideas/ideaEvidence'
import { readSources } from './ideaForms'
import type { IdeaDialogKind, IdeaWorkspaceProps } from './ideaViewProps'
import type { MessageEvidence, RecordKind } from './discussions/ideaMessageContext'
import { RecordDecisionForm, TrackQuestionForm } from './discussions/RecordDecisionDialog'
import { IdeaForm, QuestionForm } from './IdeaForm'
import { SourceLinks, SourceSelect } from './IdeaSources'
import { SuggestionModelLabel } from './SuggestionStatus'
import { buttonClass, inputClasses } from '../controlClasses'

interface IdeaDialogsProps extends IdeaWorkspaceProps {
  discovery: IdeaDiscussionState
  dialog: IdeaDialogKind | null
  /** The message that the dialog records. Missing if it was not opened from one. */
  evidence: MessageEvidence | null
  onClose: () => void
  onSource: (source: IdeaSource) => void
  /** Called after something was recorded, with what it was. */
  onRecorded: (kind: RecordKind) => void
}

function FindingFields({
  idea,
  conversations,
  evidence,
  onSource
}: Pick<IdeaDialogsProps, 'idea' | 'conversations' | 'evidence' | 'onSource'>): React.JSX.Element {
  const source = evidence?.source
  return (
    <Stack gap="sm">
      <Text size="sm">
        Edit the text if needed, then save. Adopt it as a decision only when you agree with it.
      </Text>
      <Textarea
        classNames={inputClasses}
        name="finding"
        label="Proposed finding"
        defaultValue={
          evidence?.passage ??
          conversations
            .find((conversation) => conversation.id === source?.conversationId)
            ?.turns.find((turn) => turn.id === source?.turnId)
            ?.messages.find((message) => message.id === source?.messageId)?.content
        }
        required
        autosize
        minRows={3}
        maxRows={12}
        data-autofocus
      />
      {source ? (
        <>
          <input type="hidden" name="findingSources" value={ideaSourceKey(source)} />
          <Text size="sm">Source message</Text>
          <SourceLinks sources={[source]} conversations={conversations} onSource={onSource} />
        </>
      ) : (
        <SourceSelect
          name="findingSources"
          label="Finding source messages"
          conversations={conversations}
        />
      )}
      <Button className={buttonClass} type="submit" disabled={idea.archived}>
        Save finding
      </Button>
    </Stack>
  )
}

function FindingForm({
  idea,
  state,
  conversations,
  evidence,
  onClose,
  onSource,
  onRecorded
}: Pick<
  IdeaDialogsProps,
  'idea' | 'state' | 'conversations' | 'evidence' | 'onClose' | 'onSource' | 'onRecorded'
>): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        if (
          await state.request({
            action: 'propose',
            ideaId: idea.id,
            text: String(data.get('finding')),
            sources: readSources(data, 'findingSources'),
            passage: evidence?.passage
          })
        ) {
          onClose()
          onRecorded('finding')
        }
      }}
    >
      <FindingFields {...{ idea, conversations, evidence, onSource }} />
    </form>
  )
}

function ProjectAttachment({
  idea,
  state,
  projects,
  onClose
}: Pick<IdeaDialogsProps, 'idea' | 'state' | 'projects' | 'onClose'>): React.JSX.Element {
  const [projectId, setProjectId] = useState<string | null>(idea.projectId)
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        if (projectId && (await state.request({ action: 'attach', ideaId: idea.id, projectId })))
          onClose()
      }}
    >
      <Stack gap="sm">
        <Text size="sm">
          Give future replies repository context. Your discussion stays read-only and its history is
          preserved.
        </Text>
        <Select
          classNames={inputClasses}
          label="Attach existing Project"
          value={projectId}
          onChange={setProjectId}
          required
          data={projects.map((project) => ({ value: project.id, label: project.name }))}
        />
        <Button
          className={buttonClass}
          type="submit"
          disabled={idea.archived || !projectId || projectId === idea.projectId}
        >
          Attach Project
        </Button>
      </Stack>
    </form>
  )
}

function EditIdeaDialog({
  idea,
  state,
  discovery,
  onClose
}: Pick<IdeaDialogsProps, 'idea' | 'state' | 'discovery' | 'onClose'>): React.JSX.Element {
  const [summary, setSummary] = useState<{ title: string; objective: string } | null>(null)
  const suggestion = discovery.suggestions
  return (
    <Stack>
      <Button
        variant="subtle"
        className="!text-foreground"
        disabled={!suggestion || idea.archived}
        onClick={() =>
          suggestion && setSummary({ title: suggestion.title, objective: suggestion.objective })
        }
      >
        Use discussion summary
      </Button>
      {suggestion && (
        <SuggestionModelLabel provenance={suggestion} currentTarget={discovery.stage.target} />
      )}
      <IdeaForm
        key={summary ? 'discussion' : 'saved'}
        state={state}
        idea={summary ? { ...idea, ...summary } : idea}
        onSaved={onClose}
      />
    </Stack>
  )
}

function DialogContent({
  dialog,
  idea,
  state,
  projects,
  conversations,
  discovery,
  evidence,
  onClose,
  onSource,
  onRecorded
}: IdeaDialogsProps): React.JSX.Element | null {
  const form = { idea, state, conversations, onSource }
  const onSaved = (kind: RecordKind): void => {
    onClose()
    onRecorded(kind)
  }
  switch (dialog) {
    case 'edit':
      return <EditIdeaDialog {...{ idea, state, discovery, onClose }} />
    case 'project':
      return <ProjectAttachment {...{ idea, state, projects, onClose }} />
    case 'decision':
      return (
        evidence && (
          <RecordDecisionForm {...form} evidence={evidence} onSaved={() => onSaved('decision')} />
        )
      )
    case 'question':
      return evidence ? (
        <TrackQuestionForm {...form} evidence={evidence} onSaved={() => onSaved('question')} />
      ) : (
        <QuestionForm idea={idea} state={state} onSaved={onClose} />
      )
    case 'finding':
      return <FindingForm {...form} {...{ evidence, onClose, onRecorded }} />
    default:
      return null
  }
}

export function IdeaDialogs(props: IdeaDialogsProps): React.JSX.Element {
  const titles: Record<IdeaDialogKind, string> = {
    edit: 'Edit Idea',
    project: 'Project context',
    decision: 'Record decision',
    question: props.evidence ? 'Track question' : 'Add question',
    finding: 'Save a finding'
  }
  return (
    <Modal
      opened={props.dialog !== null}
      onClose={props.onClose}
      title={props.dialog ? titles[props.dialog] : ''}
      centered
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        title: '!text-foreground',
        close: '!text-foreground-secondary'
      }}
    >
      <DialogContent {...props} />
      {props.state.error && (
        <Text role="alert" mt="sm">
          {props.state.error}
        </Text>
      )}
    </Modal>
  )
}
