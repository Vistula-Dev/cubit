import { Button, Group, Menu, Stack, Text, TextInput, Title } from '@mantine/core'
import { DotsThreeIcon } from '@phosphor-icons/react'
import type { IdeaSidebarContext } from './IdeaWorkspaceContext'
import type { Idea } from '../../../shared/ideas'
import { ideaButtonClass, ideaInputClasses } from '../utils/ideaForms'
import { SourceLinks } from './IdeaSources'

function QuestionAnswer({
  question,
  idea,
  state
}: { question: Idea['questions'][number] } & Pick<
  IdeaSidebarContext,
  'idea' | 'state'
>): React.JSX.Element {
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
        <Stack gap="xs" mt="xs">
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
    </details>
  )
}

function IdeaNextStep(props: IdeaSidebarContext): React.JSX.Element {
  const { idea, conversations, onSpecification, onDecisions } = props
  const blocking = idea.questions.filter((question) => question.blocking && !question.answer).length
  const proposals = idea.findings.filter((finding) => finding.status === 'proposed').length
  const revision = idea.revisions.at(-1)
  const discussed = conversations.some((conversation) =>
    conversation.turns.some((turn) => turn.status === 'completed')
  )
  const text = idea.archived
    ? 'This Idea is archived. Reopen it to continue.'
    : blocking
      ? `Answer ${blocking} blocking question${blocking === 1 ? '' : 's'} below before reviewing the specification.`
      : proposals
        ? `Review ${proposals} saved finding${proposals === 1 ? '' : 's'} and decide what to adopt.`
        : revision?.reviewedAt
          ? 'Your specification is reviewed. You can keep discussing or create a new revision.'
          : revision
            ? 'Read your saved draft and review it when the requirements are ready.'
            : discussed
              ? 'Draft a specification from your discussion, then check and edit the result.'
              : 'Start in the chat: describe the change and ask the agent to explore it.'
  return (
    <Stack gap="xs">
      <Title order={3} size="h5">
        Next step
      </Title>
      <Text size="sm">{text}</Text>
      {revision && (
        <Text size="xs" className="!text-foreground-secondary">
          Revision {revision.number}: {revision.reviewedAt ? 'Reviewed' : 'Draft'}
        </Text>
      )}
      {!idea.archived && !blocking && proposals > 0 && (
        <Button className={ideaButtonClass} onClick={onDecisions}>
          Review findings
        </Button>
      )}
      {(!idea.archived || revision) && (
        <Button
          className={proposals ? '!text-foreground' : ideaButtonClass}
          variant={proposals ? 'subtle' : 'filled'}
          onClick={onSpecification}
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
          <Button
            variant="subtle"
            className="!text-foreground hover:!bg-background-secondary"
            size="compact-xs"
            disabled={props.idea.archived}
            onClick={() => props.onDialog('edit')}
          >
            Edit
          </Button>
        </Group>
        <Text size="sm">{props.idea.objective}</Text>
      </Stack>
      <Stack gap={4}>
        <Title order={3} size="h5">
          Project
        </Title>
        <Text size="sm">{project?.name ?? 'Personal Idea · no Project attached'}</Text>
        <Button
          variant="subtle"
          className="!text-foreground self-start hover:!bg-background-secondary"
          size="compact-xs"
          disabled={props.idea.archived || !props.projects.length}
          onClick={() => props.onDialog('project')}
        >
          {project ? 'Change Project' : 'Attach Project'}
        </Button>
      </Stack>
    </>
  )
}

export function IdeaOverview(props: IdeaSidebarContext): React.JSX.Element {
  return (
    <Stack gap="lg" aria-label="Idea overview">
      <IdeaNextStep {...props} />
      <IdeaIdentity {...props} />
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3} size="h5">
            Open questions
          </Title>
          <Button
            variant="subtle"
            className="!text-foreground hover:!bg-background-secondary"
            size="compact-xs"
            disabled={props.idea.archived}
            onClick={() => props.onDialog('question')}
          >
            Add question
          </Button>
        </Group>
        {!props.idea.questions.length && (
          <Text size="sm" className="!text-foreground-secondary">
            No open questions saved.
          </Text>
        )}
        {props.idea.questions.map((question) => (
          <QuestionAnswer
            key={question.id}
            question={question}
            idea={props.idea}
            state={props.state}
          />
        ))}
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
      >
        Adopt decision
      </Button>
      <Button
        variant="subtle"
        className="!text-foreground hover:!bg-background-secondary"
        size="xs"
        disabled={idea.archived}
        onClick={() => decide('rejected')}
      >
        Reject
      </Button>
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
      <Text size="sm">
        Save a useful reply as a finding. Adopt it here only when you agree with it.
      </Text>
      {!props.idea.findings.length && (
        <Text size="sm">No findings yet. Use “Save finding” beneath an agent reply.</Text>
      )}
      <FindingGroup {...props} status="adopted" title="Decisions" />
      <FindingGroup {...props} status="proposed" title="Findings to review" />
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
        disabled={props.idea.archived}
        onClick={() => props.onDialog('finding')}
      >
        Add finding manually
      </Button>
    </Stack>
  )
}
