import { Button, Modal, Select, Stack, Text, Textarea } from '@mantine/core'
import { useState } from 'react'
import type { IdeaDiscussionState } from './useIdeaDiscussion'
import type { IdeaSource } from '../../../../shared/ideas/ideas'
import { ideaSourceKey } from '../../../../shared/ideas/ideaEvidence'
import { readSources } from './ideaForms'
import type { IdeaDialogKind, IdeaWorkspaceProps } from './ideaViewProps'
import { IdeaForm, QuestionForm } from './IdeaForm'
import { SourceLinks, SourceSelect } from './IdeaSources'
import { SuggestionModelLabel } from './SuggestionStatus'
import { buttonClass, inputClasses } from '../controlClasses'

interface IdeaDialogsProps extends IdeaWorkspaceProps {
  discovery: IdeaDiscussionState
  dialog: IdeaDialogKind | null
  source: IdeaSource | null
  onClose: () => void
  onSource: (source: IdeaSource) => void
  onFindingSaved: () => void
}

function FindingFields({
  idea,
  conversations,
  source,
  onSource
}: Pick<IdeaDialogsProps, 'idea' | 'conversations' | 'source' | 'onSource'>): React.JSX.Element {
  return (
    <Stack gap="sm">
      <Text size="sm">
        This reply is captured for you. Edit it if needed, then save. Adopt it as a decision only
        when you agree with it.
      </Text>
      <Textarea
        classNames={inputClasses}
        name="finding"
        label="Proposed finding"
        defaultValue={
          conversations
            .find((conversation) => conversation.id === source?.conversationId)
            ?.turns.find((turn) => turn.id === source?.turnId)
            ?.messages.find((message) => message.id === source?.messageId)?.content
        }
        required
        autosize
        minRows={3}
        autoFocus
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
  source,
  onClose,
  onSource,
  onFindingSaved
}: Pick<
  IdeaDialogsProps,
  'idea' | 'state' | 'conversations' | 'source' | 'onClose' | 'onSource' | 'onFindingSaved'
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
            sources: readSources(data, 'findingSources')
          })
        ) {
          onClose()
          onFindingSaved()
        }
      }}
    >
      <FindingFields {...{ idea, conversations, source, onSource }} />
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
  source,
  onClose,
  onSource,
  onFindingSaved
}: IdeaDialogsProps): React.JSX.Element | null {
  switch (dialog) {
    case 'edit':
      return <EditIdeaDialog {...{ idea, state, discovery, onClose }} />
    case 'project':
      return <ProjectAttachment {...{ idea, state, projects, onClose }} />
    case 'question':
      return <QuestionForm idea={idea} state={state} onSaved={onClose} />
    case 'finding':
      return (
        <FindingForm
          {...{ idea, state, conversations, source, onClose, onSource, onFindingSaved }}
        />
      )
    default:
      return null
  }
}

export function IdeaDialogs(props: IdeaDialogsProps): React.JSX.Element {
  const titles: Record<IdeaDialogKind, string> = {
    edit: 'Edit Idea',
    project: 'Project context',
    question: 'Add question',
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
