import { Button, Group, Select, Stack, Tabs, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useState } from 'react'
import type { Conversation } from '../../../shared/conversations'
import type { Idea, IdeaSource } from '../../../shared/ideas'
import type { Project } from '../models/Project'
import type { IdeaState } from '../utils/useIdeas'
import { useTabValue } from '../components/tabContext'
import { IdeaForm, QuestionForm } from '../components/IdeaForm'
import { ideaButtonClass, ideaInputClasses, readSources } from '../utils/ideaForms'
import { SourceLinks, SourceSelect } from '../components/IdeaSources'
import IdeaSpecification from '../components/IdeaSpecification'
import ConversationView from './ConversationView'

interface IdeaViewProps {
  idea: Idea
  state: IdeaState
  projects: Project[]
  conversations: Conversation[]
}

function FindingForm({ idea, state, conversations }: IdeaViewProps): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        if (
          await state.request({
            action: 'propose',
            ideaId: idea.id,
            text: String(data.get('finding')),
            sources: readSources(data, 'findingSources')
          })
        )
          form.reset()
      }}
    >
      <Stack gap="xs">
        <Textarea classNames={ideaInputClasses} name="finding" label="Proposed finding" required />
        <SourceSelect
          name="findingSources"
          label="Finding source messages"
          conversations={conversations}
        />
        <Button className={ideaButtonClass} type="submit" disabled={idea.archived}>
          Propose finding
        </Button>
      </Stack>
    </form>
  )
}

function FindingCard({
  finding,
  onSource,
  ...props
}: IdeaViewProps & {
  finding: Idea['findings'][number]
  onSource: (source: IdeaSource) => void
}): React.JSX.Element {
  return (
    <Stack gap="xs" className="rounded border border-foreground-secondary/40 p-2">
      <Text fw={600}>
        {finding.status === 'adopted'
          ? 'Human-confirmed decision'
          : finding.status === 'rejected'
            ? 'Rejected finding'
            : 'Unresolved proposal'}
      </Text>
      <Text className="whitespace-pre-wrap">{finding.text}</Text>
      <SourceLinks
        sources={finding.sources}
        conversations={props.conversations}
        onSource={onSource}
      />
      <Group>
        {(['adopted', 'rejected', 'proposed'] as const).map((status) => (
          <Button
            key={status}
            className={ideaButtonClass}
            size="xs"
            disabled={props.idea.archived || finding.status === status}
            onClick={() =>
              void props.state.request({
                action: 'decide',
                ideaId: props.idea.id,
                findingId: finding.id,
                status
              })
            }
          >
            {status === 'adopted'
              ? 'Adopt decision'
              : status === 'rejected'
                ? 'Reject finding'
                : 'Leave unresolved'}
          </Button>
        ))}
      </Group>
    </Stack>
  )
}

function Findings({
  onSource,
  ...props
}: IdeaViewProps & { onSource: (source: IdeaSource) => void }): React.JSX.Element {
  return (
    <Stack>
      <Title order={3}>Findings and decisions</Title>
      <Text size="sm">
        Proposals stay unresolved until you adopt or reject them. Adoption leaves other proposals
        visible.
      </Text>
      <FindingForm {...props} />
      {props.idea.findings.map((finding) => (
        <FindingCard key={finding.id} finding={finding} {...props} onSource={onSource} />
      ))}
    </Stack>
  )
}

function QuestionAnswer({
  question,
  idea,
  state
}: {
  question: Idea['questions'][number]
  idea: Idea
  state: IdeaState
}): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        await state.request({
          action: 'answer',
          ideaId: idea.id,
          questionId: question.id,
          answer: String(new FormData(event.currentTarget).get('answer'))
        })
      }}
    >
      <Stack gap="xs">
        <Text fw={600}>
          {question.text} {question.blocking && !question.answer ? '(blocking)' : ''}
        </Text>
        <Text size="sm">{question.answer ? `Human answer: ${question.answer}` : 'Unresolved'}</Text>
        <TextInput
          classNames={ideaInputClasses}
          label="Human answer"
          name="answer"
          required
          defaultValue={question.answer ?? ''}
        />
        <Button className={ideaButtonClass} type="submit" disabled={idea.archived}>
          Save answer
        </Button>
      </Stack>
    </form>
  )
}

function IdeaDetails({ idea, state, projects }: IdeaViewProps): React.JSX.Element {
  return (
    <Stack>
      <IdeaForm key={idea.id} idea={idea} state={state} projects={projects} />
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          await state.request({
            action: 'attach',
            ideaId: idea.id,
            projectId: String(new FormData(event.currentTarget).get('projectId'))
          })
        }}
      >
        <Stack gap="xs">
          <Text>
            Context:{' '}
            {projects.find((project) => project.id === idea.projectId)?.name ??
              'Personal advisory directory'}
          </Text>
          <Select
            classNames={ideaInputClasses}
            label="Attach existing Project"
            name="projectId"
            required
            defaultValue={idea.projectId}
            data={projects.map((project) => ({ value: project.id, label: project.name }))}
          />
          <Button
            className={ideaButtonClass}
            type="submit"
            disabled={idea.archived || !projects.length}
          >
            Attach Project
          </Button>
          <Text size="xs">
            Attachment preserves discussion and updates context for subsequent Turns.
          </Text>
        </Stack>
      </form>
      <Title order={3}>Questions</Title>
      <QuestionForm idea={idea} state={state} />
      {idea.questions.map((question) => (
        <QuestionAnswer key={question.id} question={question} idea={idea} state={state} />
      ))}
    </Stack>
  )
}

function FocusForm({
  idea,
  state,
  onCreated
}: {
  idea: Idea
  state: IdeaState
  onCreated: (id: string) => void
}): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        const reply = await state.request({
          action: 'focus',
          ideaId: idea.id,
          title: String(new FormData(form).get('focus'))
        })
        if (reply) {
          onCreated(reply.find((record) => record.id === idea.id)!.conversationIds.at(-1)!)
          form.reset()
        }
      }}
    >
      <Group align="end" wrap="nowrap">
        <TextInput
          classNames={ideaInputClasses}
          label="Focused Conversation title"
          name="focus"
          required
          maxLength={200}
          className="flex-1"
        />
        <Button className={ideaButtonClass} type="submit" disabled={idea.archived}>
          Add focused Conversation
        </Button>
      </Group>
    </form>
  )
}

function EvidencePreview({
  source,
  conversations
}: {
  source: IdeaSource | null
  conversations: Conversation[]
}): React.JSX.Element | null {
  if (!source) return null
  const conversation = conversations.find(
    (conversation) => conversation.id === source.conversationId
  )
  const message = conversation?.turns
    .find((turn) => turn.id === source.turnId)
    ?.messages.find((message) => message.id === source.messageId)
  return (
    <section
      aria-label="Source message"
      className="max-h-48 overflow-y-auto rounded border border-foreground-secondary p-2"
    >
      <Text fw={600}>
        {conversation?.title} · {message?.role}
      </Text>
      <Text className="whitespace-pre-wrap">{message?.content}</Text>
    </section>
  )
}

function DiscoveryPanel({
  idea,
  state,
  conversations,
  selectedId,
  onSelect,
  source
}: IdeaViewProps & {
  selectedId: string
  onSelect: (id: string) => void
  source: IdeaSource | null
}): React.JSX.Element {
  return (
    <section aria-label="Idea discovery" className="flex min-h-0 min-w-0 flex-col gap-2">
      <Select
        classNames={ideaInputClasses}
        label="Idea Conversation"
        value={selectedId}
        onChange={(id) => id && onSelect(id)}
        data={idea.conversationIds.map((id, index) => ({
          value: id,
          label: `${index === 0 ? 'Main discovery' : 'Focused'} · ${conversations.find((conversation) => conversation.id === id)?.title ?? 'Conversation'}`
        }))}
      />
      <FocusForm idea={idea} state={state} onCreated={onSelect} />
      <EvidencePreview source={source} conversations={conversations} />
      {idea.archived && <Text>This Idea is archived. Reopen it to continue discussion.</Text>}
      <div className="min-h-0 flex-1">
        <ConversationView
          key={selectedId}
          conversationId={selectedId}
          advisory
          disabled={idea.archived}
          onConversationChange={() => {}}
          onOpenWorkItem={() => {}}
          source={source?.conversationId === selectedId ? source : undefined}
        />
      </div>
    </section>
  )
}

function IdeaEvidence(
  props: IdeaViewProps & { onSource: (source: IdeaSource) => void }
): React.JSX.Element {
  const [section, setSection] = useState<string | null>('details')
  return (
    <section
      aria-label="Idea evidence and specification"
      className="min-h-0 min-w-0 overflow-y-auto"
    >
      <Tabs
        value={section}
        onChange={setSection}
        classNames={{
          tab: '!text-foreground data-[active]:!border-foreground',
          list: '!border-foreground-secondary/40',
          panel: 'pt-3'
        }}
      >
        <Tabs.List>
          <Tabs.Tab value="details">Details and questions</Tabs.Tab>
          <Tabs.Tab value="findings">Findings</Tabs.Tab>
          <Tabs.Tab value="specification">Specification</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="details">
          <IdeaDetails {...props} />
        </Tabs.Panel>
        <Tabs.Panel value="findings">
          <Findings {...props} />
        </Tabs.Panel>
        <Tabs.Panel value="specification">
          <IdeaSpecification {...props} />
        </Tabs.Panel>
      </Tabs>
    </section>
  )
}

export default function IdeaView(props: IdeaViewProps): React.JSX.Element {
  const [selected, setSelected] = useTabValue<string | null>('idea-conversation', null)
  const [source, setSource] = useState<IdeaSource | null>(null)
  const conversations = props.conversations.filter((conversation) =>
    props.idea.conversationIds.includes(conversation.id)
  )
  const onSource = (source: IdeaSource): void => {
    setSource(source)
    setSelected(source.conversationId)
  }
  return (
    <main className="flex h-full min-h-0 flex-col gap-3">
      <Group justify="space-between">
        <Title order={1}>{props.idea.title}</Title>
        <Button
          className={ideaButtonClass}
          onClick={() =>
            void props.state.request({
              action: 'archive',
              ideaId: props.idea.id,
              archived: !props.idea.archived
            })
          }
        >
          {props.idea.archived ? 'Reopen Idea' : 'Archive Idea'}
        </Button>
      </Group>
      {props.state.error && <Text role="alert">{props.state.error}</Text>}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-2">
        <DiscoveryPanel
          {...props}
          conversations={conversations}
          selectedId={
            selected && props.idea.conversationIds.includes(selected)
              ? selected
              : props.idea.conversationIds[0]
          }
          onSelect={(id) => {
            setSelected(id)
            setSource(null)
          }}
          source={source}
        />
        <IdeaEvidence {...props} conversations={conversations} onSource={onSource} />
      </div>
    </main>
  )
}
