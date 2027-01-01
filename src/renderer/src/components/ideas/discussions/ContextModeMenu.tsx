import { Button, Checkbox, Menu, Text } from '@mantine/core'
import { CaretDownIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { isConversationTurnActive, type Conversation } from '../../../../../shared/conversations'
import {
  discussionContextOf,
  includesQuestions,
  isNarrowerContext,
  type DiscussionContext,
  type DiscussionContextMode
} from '../../../../../shared/ideas/discussionContext'
import { ConfirmationContent, DialogFrame } from '../../ConfirmationModal'
import type { IdeaWorkspaceProps } from '../ideaViewProps'

const modes: Record<DiscussionContextMode, { name: string; description: string }> = {
  shared: {
    name: 'Shared Idea context',
    description: 'Objective, other discussions, decisions and questions'
  },
  decisionsOnly: {
    name: 'Decisions only',
    description: 'Objective and adopted decisions'
  },
  independent: {
    name: 'Independent assessment',
    description: 'Objective only, for an unbiased second opinion'
  }
}
const modeOrder: DiscussionContextMode[] = ['shared', 'decisionsOnly', 'independent']
const itemClass = '!text-foreground hover:!bg-foreground-secondary/10'

function withMode(mode: DiscussionContextMode, { project }: DiscussionContext): DiscussionContext {
  return mode === 'decisionsOnly' ? { mode, project, questions: false } : { mode, project }
}

interface ContextEntriesProps {
  context: DiscussionContext
  hasProject: boolean
  onChange: (context: DiscussionContext) => void
}

function ModeEntries({
  context,
  onChange
}: Pick<ContextEntriesProps, 'context' | 'onChange'>): React.JSX.Element {
  return (
    <>
      <Menu.Label className="!text-foreground-secondary">The agent receives</Menu.Label>
      {modeOrder.map((mode) => (
        <Menu.RadioItem
          key={mode}
          value={mode}
          aria-label={modes[mode].name}
          aria-description={modes[mode].description}
          className={itemClass}
          closeMenuOnClick
          checked={mode === context.mode}
          onChange={() => {
            if (mode !== context.mode) onChange(withMode(mode, context))
          }}
        >
          {modes[mode].name}
          <Text size="xs" className="!text-foreground-secondary">
            {modes[mode].description}
          </Text>
        </Menu.RadioItem>
      ))}
    </>
  )
}

function SourceEntries({ context, hasProject, onChange }: ContextEntriesProps): React.JSX.Element {
  return (
    <>
      <Menu.Label className="!text-foreground-secondary">Sources</Menu.Label>
      <Menu.CheckboxItem
        className={itemClass}
        closeMenuOnClick
        disabled={!hasProject}
        checked={hasProject && context.project}
        onChange={(project) => onChange({ ...context, project })}
      >
        Attached Project
      </Menu.CheckboxItem>
      <Menu.CheckboxItem
        className={itemClass}
        closeMenuOnClick
        disabled={context.mode !== 'decisionsOnly'}
        checked={includesQuestions(context)}
        onChange={(questions) => {
          if (context.mode === 'decisionsOnly') onChange({ ...context, questions })
        }}
      >
        Tracked questions
      </Menu.CheckboxItem>
    </>
  )
}

/** Tells that a used discussion loses its provider session before its context gets narrower. */
function NewSessionDialog({
  onConfirm,
  onCancel
}: {
  onConfirm: (keepMessages: boolean) => void
  onCancel: () => void
}): React.JSX.Element {
  const [keepMessages, setKeepMessages] = useState(false)
  return (
    <DialogFrame title="Start a new session?" onClose={onCancel}>
      <ConfirmationContent
        text="The agent already knows more than the new context allows. Your next message starts a new provider session. Earlier messages stay readable here."
        confirmLabel="Change context"
        onConfirm={() => onConfirm(keepMessages)}
        onCancel={onCancel}
      >
        <Checkbox
          label="Send the earlier messages of this discussion to the new session"
          description="They can repeat what the new context leaves out."
          classNames={{ label: '!text-foreground', description: '!text-foreground-secondary' }}
          checked={keepMessages}
          onChange={(event) => setKeepMessages(event.currentTarget.checked)}
        />
      </ConfirmationContent>
    </DialogFrame>
  )
}

/** Shows and changes what the agent of a discussion knows of its Idea. */
export function ContextModeMenu({
  idea,
  state,
  conversation
}: Pick<IdeaWorkspaceProps, 'idea' | 'state'> & {
  conversation: Conversation
}): React.JSX.Element {
  const [narrower, setNarrower] = useState<DiscussionContext | null>(null)
  const context = discussionContextOf(conversation)
  const change = (next: DiscussionContext, keepMessages: boolean): void => {
    setNarrower(null)
    void state.request({
      action: 'changeContext',
      ideaId: idea.id,
      conversationId: conversation.id,
      context: next,
      keepMessages
    })
  }
  const requestChange = (next: DiscussionContext): void => {
    if (conversation.turns.length && isNarrowerContext(next, context)) setNarrower(next)
    else change(next, true)
  }
  return (
    <>
      <Menu position="bottom-start" width={320}>
        <Menu.Target>
          <Button
            aria-label="Change context"
            aria-description={modes[context.mode].name}
            title="Change context"
            variant="subtle"
            size="xs"
            className="!text-foreground-secondary hover:!bg-background-secondary disabled:!bg-transparent disabled:!opacity-50"
            disabled={idea.archived || isConversationTurnActive(conversation.turns.at(-1))}
            rightSection={<CaretDownIcon aria-hidden size={14} />}
          >
            {modes[context.mode].name}
          </Button>
        </Menu.Target>
        <Menu.Dropdown className="max-w-[calc(100vw-1rem)] !bg-background-secondary !border-foreground-secondary/20">
          <ModeEntries context={context} onChange={requestChange} />
          <Menu.Divider className="!border-foreground-secondary/20" />
          <SourceEntries
            context={context}
            hasProject={idea.projectId !== null}
            onChange={requestChange}
          />
        </Menu.Dropdown>
      </Menu>
      {narrower && (
        <NewSessionDialog
          onConfirm={(keepMessages) => change(narrower, keepMessages)}
          onCancel={() => setNarrower(null)}
        />
      )}
    </>
  )
}
