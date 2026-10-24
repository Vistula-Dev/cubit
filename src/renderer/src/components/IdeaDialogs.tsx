import { Button, Modal, Select, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useState } from 'react'
import type { IdeaSource } from '../../../shared/ideas'
import { ideaButtonClass, ideaInputClasses, readSources, sourceKey } from '../utils/ideaForms'
import type { IdeaDialogKind, IdeaWorkspaceContext } from './IdeaWorkspaceContext'
import { IdeaForm, QuestionForm } from './IdeaForm'
import { SourceLinks, SourceSelect } from './IdeaSources'

interface IdeaDialogsProps extends IdeaWorkspaceContext {
  dialog: IdeaDialogKind | null
  source: IdeaSource | null
  onClose: () => void
  onConversation: (id: string) => void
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
        Summarize what is worth keeping. You can adopt this finding as a decision after reviewing
        it.
      </Text>
      <Textarea
        classNames={ideaInputClasses}
        name="finding"
        label="Proposed finding"
        required
        autosize
        minRows={3}
        autoFocus
      />
      {source ? (
        <>
          <input type="hidden" name="findingSources" value={sourceKey(source)} />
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
      <Button className={ideaButtonClass} type="submit" disabled={idea.archived}>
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
}: IdeaDialogsProps): React.JSX.Element {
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
}: IdeaDialogsProps): React.JSX.Element {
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
          classNames={ideaInputClasses}
          label="Attach existing Project"
          value={projectId}
          onChange={setProjectId}
          required
          data={projects.map((project) => ({ value: project.id, label: project.name }))}
        />
        <Button
          className={ideaButtonClass}
          type="submit"
          disabled={idea.archived || !projectId || projectId === idea.projectId}
        >
          Attach Project
        </Button>
      </Stack>
    </form>
  )
}

function ResearchForm({
  idea,
  state,
  onClose,
  onConversation
}: IdeaDialogsProps): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const reply = await state.request({
          action: 'focus',
          ideaId: idea.id,
          title: String(new FormData(event.currentTarget).get('focus'))
        })
        if (reply) {
          onConversation(reply.find((record) => record.id === idea.id)!.conversationIds.at(-1)!)
          onClose()
        }
      }}
    >
      <Stack gap="sm">
        <Text size="sm">
          Explore one question separately. This discussion is included when drafting the Idea
          specification.
        </Text>
        <TextInput
          classNames={ideaInputClasses}
          label="Research topic"
          name="focus"
          required
          maxLength={200}
          autoFocus
        />
        <Button className={ideaButtonClass} type="submit" disabled={idea.archived}>
          Start research chat
        </Button>
      </Stack>
    </form>
  )
}

function DialogContent(props: IdeaDialogsProps): React.JSX.Element | null {
  switch (props.dialog) {
    case 'edit':
      return <IdeaForm {...props} onSaved={props.onClose} />
    case 'project':
      return <ProjectAttachment {...props} />
    case 'research':
      return <ResearchForm {...props} />
    case 'question':
      return <QuestionForm {...props} onSaved={props.onClose} />
    case 'finding':
      return <FindingForm {...props} />
    default:
      return null
  }
}

export default function IdeaDialogs(props: IdeaDialogsProps): React.JSX.Element {
  const titles: Record<IdeaDialogKind, string> = {
    edit: 'Edit Idea',
    project: 'Project context',
    research: 'Start research chat',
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
