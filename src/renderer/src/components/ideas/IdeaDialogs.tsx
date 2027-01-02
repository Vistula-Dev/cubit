import { Button, Modal, Select, Stack, Text, Textarea } from '@mantine/core'
import { useState } from 'react'
import type { IdeaDiscussionState } from './useIdeaDiscussion'
import type { IdeaSource } from '../../../../shared/ideas/ideas'
import { readSources } from './ideaForms'
import type { IdeaDialogKind, IdeaWorkspaceProps } from './ideaViewProps'
import type { MessageEvidence, RecordKind } from './discussions/ideaMessageContext'
import {
  RecordDecisionForm,
  SaveFindingForm,
  TrackQuestionForm
} from './discussions/RecordDecisionDialog'
import { IdeaForm, QuestionForm } from './IdeaForm'
import { SourceSelect } from './IdeaSources'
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

/** Saves a finding whose source messages the user picks. */
function FindingForm({
  idea,
  state,
  conversations,
  onSaved
}: Pick<IdeaDialogsProps, 'idea' | 'state' | 'conversations'> & {
  onSaved: () => void
}): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const saved = await state.request({
          action: 'propose',
          ideaId: idea.id,
          text: String(data.get('finding')),
          sources: readSources(data, 'findingSources')
        })
        if (saved) onSaved()
      }}
    >
      <Stack gap="sm">
        <Textarea
          classNames={inputClasses}
          name="finding"
          label="Proposed finding"
          required
          autosize
          minRows={3}
          data-autofocus
        />
        <SourceSelect
          name="findingSources"
          label="Finding source messages"
          conversations={conversations}
        />
        <Button className={buttonClass} type="submit" disabled={idea.archived}>
          Save finding
        </Button>
      </Stack>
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
      return evidence ? (
        <SaveFindingForm {...form} evidence={evidence} onSaved={() => onSaved('finding')} />
      ) : (
        <FindingForm {...form} onSaved={() => onSaved('finding')} />
      )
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
