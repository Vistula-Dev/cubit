import { useEffect, useRef, useState } from 'react'
import { Button, Group, Menu, Modal, Stack, Text, Textarea, Title } from '@mantine/core'
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  DotsThreeIcon,
  FolderSimpleIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlusIcon,
  XIcon
} from '@phosphor-icons/react'
import type { IdeaSidebarContext } from './IdeaWorkspaceContext'
import type { Idea } from '../../../shared/ideas'
import { ideaButtonClass, ideaInputClasses } from '../utils/ideaForms'
import {
  DiscussionRefresh,
  SuggestedFindings,
  SuggestedQuestions,
  SuggestedAnswer
} from './IdeaDiscussionSuggestions'
import { SourceLinks } from './IdeaSources'
import { IdeaIconButton } from './IdeaIconButton'
import { IdeaProjectCreator } from './IdeaProjectCreator'
import {
  ideaDiscussionBytes,
  ideaDiscussionLimitLabel,
  ideaDiscussionMaxBytes,
  ideaDiscussionWarningBytes
} from '../../../shared/ideaDiscussionSize'

function HumanAnswerInput({ answer }: { answer: string | null }): React.JSX.Element {
  const input = useRef<HTMLTextAreaElement>(null)
  const edited = useRef(false)
  useEffect(() => {
    if (input.current && !edited.current) input.current.value = answer ?? ''
  }, [answer])
  return (
    <Textarea
      ref={input}
      classNames={ideaInputClasses}
      label="Human answer"
      name="answer"
      required
      autosize
      minRows={3}
      defaultValue={answer ?? ''}
      onChange={() => {
        edited.current = true
      }}
    />
  )
}

interface QuestionAnswerProps extends Pick<IdeaSidebarContext, 'idea' | 'state'> {
  question: Idea['questions'][number]
}

function AnswerFields({
  question,
  idea,
  state,
  onSaved
}: QuestionAnswerProps & { onSaved: () => void }): React.JSX.Element {
  const [pending, setPending] = useState(false)
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const answer = String(new FormData(event.currentTarget).get('answer'))
        setPending(true)
        try {
          if (
            await state.request({
              action: 'answer',
              ideaId: idea.id,
              questionId: question.id,
              answer
            })
          )
            onSaved()
        } finally {
          setPending(false)
        }
      }}
    >
      <Stack gap="xs" mt="xs">
        <Text size="sm">{question.text}</Text>
        <HumanAnswerInput answer={question.answer} />
        {state.error && (
          <Text role="alert" size="sm">
            {state.error}
          </Text>
        )}
        <Button
          className={ideaButtonClass}
          type="submit"
          disabled={idea.archived}
          loading={pending}
          loaderProps={{ color: 'var(--color-background)' }}
        >
          Save answer
        </Button>
      </Stack>
    </form>
  )
}

function QuestionAnswerForm(props: QuestionAnswerProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const [version, setVersion] = useState(0)
  return (
    <>
      <IdeaIconButton
        label="Edit answer"
        icon={<PencilSimpleIcon aria-hidden size={16} />}
        disabled={props.idea.archived}
        onClick={() => setOpened(true)}
      />
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Edit answer"
        size="sm"
        centered
        keepMounted
        classNames={{
          content: '!bg-background !text-foreground',
          header: '!bg-background !text-foreground',
          close: 'sidebar-button'
        }}
      >
        <AnswerFields
          key={version}
          {...props}
          onSaved={() => {
            setOpened(false)
            setVersion((current) => current + 1)
          }}
        />
      </Modal>
    </>
  )
}

function QuestionAnswer({
  question,
  ...props
}: { question: Idea['questions'][number] } & IdeaSidebarContext): React.JSX.Element {
  const { idea, state } = props
  const answer = !question.answer
    ? props.discovery.suggestions?.answers.find((answer) => answer.questionId === question.id)
    : undefined
  return (
    <details className="border-b border-foreground-secondary/20 pb-3">
      <summary className="cursor-pointer text-sm">
        {question.text}
        {question.blocking && !question.answer ? ' · Blocks review' : ''}
      </summary>
      {question.answer && (
        <Text size="sm" mt="xs">
          Answer: {question.answer}
        </Text>
      )}
      {answer && <SuggestedAnswer {...props} answer={answer} />}
      <Group gap={2}>
        <IdeaIconButton
          label="Research this question"
          icon={<MagnifyingGlassIcon aria-hidden size={16} />}
          disabled={idea.archived}
          onClick={() => props.onResearchQuestion(question)}
        />
        <QuestionAnswerForm question={question} idea={idea} state={state} />
      </Group>
    </details>
  )
}

function IdeaNextStep(props: IdeaSidebarContext): React.JSX.Element {
  const revision = props.idea.revisions.at(-1)
  const blocking = props.idea.questions.filter(
    (question) => question.blocking && !question.answer
  ).length
  const discussed = props.conversations.some((conversation) =>
    conversation.turns.some((turn) => turn.status === 'completed')
  )
  const discussionBytes = ideaDiscussionBytes(props.conversations)
  return (
    <Stack gap="xs">
      <Title order={3} size="h5">
        Specification
      </Title>
      <Text size="sm" className="!text-foreground-secondary">
        {revision
          ? `Revision ${revision.number} · ${revision.reviewedAt ? 'Reviewed' : 'Draft'}`
          : discussed
            ? 'No saved specification yet.'
            : 'Start with a conversation about your idea.'}
      </Text>
      {discussionBytes >= ideaDiscussionWarningBytes && (
        <Text size="sm" role="status" className="!text-foreground-secondary">
          {discussionBytes > ideaDiscussionMaxBytes
            ? `This discussion exceeds the ${ideaDiscussionLimitLabel} limit for drafting a specification.`
            : `This discussion is approaching the ${ideaDiscussionLimitLabel} limit for drafting a specification (${Math.floor(discussionBytes / 1000)} KB).`}
        </Text>
      )}
      {blocking > 0 && (
        <Text size="xs">
          {blocking} open question{blocking === 1 ? '' : 's'} block review.
        </Text>
      )}
      {(!props.idea.archived || revision) && (
        <Button
          radius="xl"
          className="!bg-background !text-foreground hover:!bg-foreground/10"
          disabled={!revision && (!discussed || discussionBytes > ideaDiscussionMaxBytes)}
          onClick={props.onSpecification}
        >
          {revision ? 'Open specification' : 'Draft specification'}
        </Button>
      )}
    </Stack>
  )
}

function IdeaIdentity(props: IdeaSidebarContext): React.JSX.Element {
  const project = props.projects.find((project) => project.id === props.idea.projectId)
  return (
    <>
      <Stack gap={4}>
        <Group justify="space-between">
          <Title order={3} size="h5">
            Objective
          </Title>
          <IdeaIconButton
            label="Edit objective"
            icon={<PencilSimpleIcon aria-hidden size={16} />}
            disabled={props.idea.archived}
            onClick={() => props.onDialog('edit')}
          />
        </Group>
        <Text size="sm">{props.idea.objective}</Text>
      </Stack>
      <Stack gap={4}>
        <Group justify="space-between">
          <Title order={3} size="h5">
            Project
          </Title>
          <IdeaIconButton
            label={project ? 'Change Project' : 'Attach Project'}
            icon={<FolderSimpleIcon aria-hidden size={16} />}
            disabled={props.idea.archived || !props.projects.length}
            onClick={() => props.onDialog('project')}
          />
        </Group>
        <Text size="sm">{project?.name ?? 'No project attached'}</Text>
        {!props.idea.projectId && <IdeaProjectCreator {...props} />}
      </Stack>
    </>
  )
}

export function IdeaOverview(props: IdeaSidebarContext): React.JSX.Element {
  return (
    <Stack gap="lg" aria-label="Idea overview">
      <IdeaNextStep {...props} />
      <DiscussionRefresh {...props} />
      <IdeaIdentity {...props} />
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3} size="h5">
            Open questions
          </Title>
          <IdeaIconButton
            label="Add question"
            icon={<PlusIcon aria-hidden size={16} />}
            disabled={props.idea.archived}
            onClick={() => props.onDialog('question')}
          />
        </Group>
        {!props.idea.questions.length && (
          <Text size="sm" className="!text-foreground-secondary">
            No tracked questions yet.
          </Text>
        )}
        {props.idea.questions.map((question) => (
          <QuestionAnswer key={question.id} question={question} {...props} />
        ))}
        <SuggestedQuestions {...props} />
      </Stack>
    </Stack>
  )
}

function FindingStatusMenu({
  finding,
  disabled,
  onDecide
}: {
  finding: Idea['findings'][number]
  disabled: boolean
  onDecide: (status: Idea['findings'][number]['status']) => void
}): React.JSX.Element {
  return (
    <Menu>
      <Menu.Target>
        <Button
          variant="subtle"
          className="!text-foreground self-start hover:!bg-background-secondary"
          size="compact-xs"
          disabled={disabled}
          rightSection={<DotsThreeIcon size={14} />}
        >
          Change status
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary !border-foreground-secondary/20">
        <Menu.Item
          className="!text-foreground hover:!bg-background-secondary"
          onClick={() => onDecide('proposed')}
        >
          Leave unresolved
        </Menu.Item>
        <Menu.Item
          className="!text-foreground hover:!bg-background-secondary"
          onClick={() => onDecide(finding.status === 'adopted' ? 'rejected' : 'adopted')}
        >
          {finding.status === 'adopted' ? 'Reject finding' : 'Adopt decision'}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function FindingActions({
  finding,
  idea,
  state
}: { finding: Idea['findings'][number] } & Pick<
  IdeaSidebarContext,
  'idea' | 'state'
>): React.JSX.Element {
  const decide = (status: Idea['findings'][number]['status']): void => {
    void state.request({ action: 'decide', ideaId: idea.id, findingId: finding.id, status })
  }
  return finding.status === 'proposed' ? (
    <Group gap="xs">
      <Button
        className={ideaButtonClass}
        size="xs"
        disabled={idea.archived}
        onClick={() => decide('adopted')}
        leftSection={<CheckIcon aria-hidden size={14} />}
      >
        Adopt decision
      </Button>
      <Button
        variant="subtle"
        className="!text-foreground hover:!bg-background-secondary"
        size="xs"
        disabled={idea.archived}
        onClick={() => decide('rejected')}
        leftSection={<XIcon aria-hidden size={14} />}
      >
        Reject
      </Button>
    </Group>
  ) : finding.status === 'adopted' ? (
    <Group gap={2}>
      <IdeaIconButton
        label="Leave unresolved"
        icon={<ArrowCounterClockwiseIcon aria-hidden size={16} />}
        disabled={idea.archived}
        onClick={() => decide('proposed')}
      />
      <IdeaIconButton
        label="Reject finding"
        icon={<XIcon aria-hidden size={16} />}
        disabled={idea.archived}
        onClick={() => decide('rejected')}
      />
    </Group>
  ) : (
    <FindingStatusMenu finding={finding} disabled={idea.archived} onDecide={decide} />
  )
}

function FindingCard({
  finding,
  ...props
}: { finding: Idea['findings'][number] } & IdeaSidebarContext): React.JSX.Element {
  return (
    <Stack gap="xs" className="border-b border-foreground-secondary/20 pb-4">
      <Text className="whitespace-pre-wrap" size="sm">
        {finding.text}
      </Text>
      <SourceLinks
        sources={finding.sources}
        conversations={props.conversations}
        onSource={props.onSource}
      />
      <FindingActions finding={finding} idea={props.idea} state={props.state} />
    </Stack>
  )
}

function FindingGroup({
  status,
  title,
  ...props
}: {
  status: Idea['findings'][number]['status']
  title: string
} & IdeaSidebarContext): React.JSX.Element | null {
  const findings = props.idea.findings.filter((finding) => finding.status === status)
  return findings.length ? (
    <Stack gap="sm">
      <Title order={3} size="h5">
        {title}
      </Title>
      {findings.map((finding) => (
        <FindingCard key={finding.id} finding={finding} {...props} />
      ))}
    </Stack>
  ) : null
}

export function IdeaDecisions(props: IdeaSidebarContext): React.JSX.Element {
  return (
    <Stack gap="lg" aria-label="Idea decisions">
      <DiscussionRefresh {...props} />
      {!props.idea.findings.length && (
        <Text size="sm">
          Findings from your discussion appear here. Keep what matters, then adopt decisions you
          agree with.
        </Text>
      )}
      <FindingGroup {...props} status="adopted" title="Decisions" />
      <FindingGroup {...props} status="proposed" title="Findings to review" />
      <SuggestedFindings {...props} />
      {props.idea.findings.some((finding) => finding.status === 'rejected') && (
        <details>
          <summary className="cursor-pointer text-sm text-foreground-secondary">
            Rejected findings (
            {props.idea.findings.filter((finding) => finding.status === 'rejected').length})
          </summary>
          <FindingGroup {...props} status="rejected" title="Rejected findings" />
        </details>
      )}
      <Button
        variant="subtle"
        className="!text-foreground self-start hover:!bg-background-secondary"
        disabled={
          props.idea.archived ||
          !props.conversations.some((conversation) =>
            conversation.turns.some(
              (turn) =>
                turn.status === 'completed' &&
                turn.messages.some((message) => message.role === 'assistant')
            )
          )
        }
        onClick={() => props.onDialog('finding')}
        leftSection={<PlusIcon aria-hidden size={16} />}
      >
        Save a reply
      </Button>
    </Stack>
  )
}
