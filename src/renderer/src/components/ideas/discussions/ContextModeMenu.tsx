import { Button, Checkbox, Menu, Text } from '@mantine/core'
import { CaretDownIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { isConversationTurnActive, type Conversation } from '../../../../../shared/conversations'
import {
  discussionContextNames,
  discussionContextOf,
  includesQuestions,
  isNarrowerContext,
  type DiscussionContext,
  type DiscussionContextMode
} from '../../../../../shared/ideas/discussionContext'
import { ConfirmationModal } from '../../ConfirmationModal'
import { menuItemClass } from '../../controlClasses'
import type { IdeaWorkspaceProps } from '../ideaViewProps'

const descriptions: Record<DiscussionContextMode, string> = {
  shared: 'Objective, other discussions, decisions and questions',
  decisionsOnly: 'Objective and adopted decisions',
  independent: 'Objective only, for an unbiased second opinion'
}
const modeOrder: DiscussionContextMode[] = ['shared', 'decisionsOnly', 'independent']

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
          aria-label={discussionContextNames[mode]}
          aria-description={descriptions[mode]}
          className={menuItemClass}
          closeMenuOnClick
          checked={mode === context.mode}
          onChange={() => {
            if (mode !== context.mode) onChange(withMode(mode, context))
          }}
        >
          {discussionContextNames[mode]}
          <Text size="xs" className="!text-foreground-secondary">
            {descriptions[mode]}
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
        className={menuItemClass}
        closeMenuOnClick
        disabled={!hasProject}
        checked={hasProject && context.project}
        onChange={(project) => onChange({ ...context, project })}
      >
        Attached Project
      </Menu.CheckboxItem>
      <Menu.CheckboxItem
        className={menuItemClass}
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

/** Tells that a used discussion loses its session before its context gets narrower. */
function NewSessionDialog({
  onConfirm,
  onCancel
}: {
  onConfirm: (keepMessages: boolean) => void
  onCancel: () => void
}): React.JSX.Element {
  const [keepMessages, setKeepMessages] = useState(false)
  return (
    <ConfirmationModal
      title="Start a new session?"
      text="The agent already knows more than the new context allows, so your next message starts a new session. Earlier messages stay readable here."
      confirmLabel="Change context"
      onConfirm={() => onConfirm(keepMessages)}
      onCancel={onCancel}
    >
      <Checkbox
        label="Send the earlier messages of this discussion to the new session"
        description="They can repeat what the new context leaves out."
        classNames={{
          label: '!text-foreground',
          description: '!text-foreground-secondary',
          input: '!bg-background !border-foreground-secondary',
          icon: '!text-foreground'
        }}
        checked={keepMessages}
        onChange={(event) => setKeepMessages(event.currentTarget.checked)}
      />
    </ConfirmationModal>
  )
}

function ContextMenu({
  disabled,
  ...entries
}: ContextEntriesProps & { disabled: boolean }): React.JSX.Element {
  const name = discussionContextNames[entries.context.mode]
  return (
    <Menu position="bottom-start" width={320}>
      <Menu.Target>
        <Button
          aria-label="Change context"
          aria-description={name}
          title="Change context"
          variant="subtle"
          size="xs"
          className="!text-foreground-secondary hover:!bg-background-secondary disabled:!bg-transparent disabled:!opacity-50"
          disabled={disabled}
          rightSection={<CaretDownIcon aria-hidden size={14} />}
        >
          {name}
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="max-w-[calc(100vw-1rem)] !bg-background-secondary !border-foreground-secondary/20">
        <ModeEntries {...entries} />
        <Menu.Divider className="!border-foreground-secondary/20" />
        <SourceEntries {...entries} />
      </Menu.Dropdown>
    </Menu>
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
  return (
    <>
      <ContextMenu
        context={context}
        hasProject={idea.projectId !== null}
        disabled={idea.archived || isConversationTurnActive(conversation.turns.at(-1))}
        onChange={(next) => {
          if (conversation.turns.length && isNarrowerContext(next, context)) setNarrower(next)
          else change(next, true)
        }}
      />
      {narrower && (
        <NewSessionDialog
          onConfirm={(keepMessages) => change(narrower, keepMessages)}
          onCancel={() => setNarrower(null)}
        />
      )}
    </>
  )
}
