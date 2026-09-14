import { Button, Stack, Text, Textarea, Title } from '@mantine/core'
import { PaperPlaneTiltIcon, StopIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationRequest,
  type ConversationTurn
} from '../../../shared/conversations'
import { BackButton } from '../components/BackButton'
import type { Project } from '../models/Project'

interface ConversationViewProps {
  onBack: () => void
  project: Project
}

interface ConversationController {
  active: boolean
  conversation: Conversation | null
  error: string | null
  send: (prompt: string) => Promise<void>
  stop: () => Promise<void>
}

function Turn({ turn }: { turn: ConversationTurn }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text fw={700}>You</Text>
      <Text className="whitespace-pre-wrap">{turn.prompt}</Text>
      <Text fw={700}>Codex</Text>
      <Text className="whitespace-pre-wrap">
        {turn.assistantText || (turn.status === 'failed' ? 'Turn failed.' : 'Working…')}
      </Text>
      <Text c="dimmed" size="sm">
        {turn.status}
      </Text>
    </Stack>
  )
}

function Composer({
  active,
  onSend,
  onStop
}: {
  active: boolean
  onSend: (prompt: string) => Promise<void>
  onStop: () => Promise<void>
}): React.JSX.Element {
  const [prompt, setPrompt] = useState('')
  const send = async (): Promise<void> => {
    if (!prompt.trim() || active) return
    const value = prompt
    setPrompt('')
    await onSend(value)
  }

  return (
    <Stack gap="xs">
      <Textarea
        aria-label="Message Codex"
        autosize
        disabled={active}
        minRows={4}
        onChange={(event) => setPrompt(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            void send()
          }
        }}
        placeholder="Ask Codex about this Project…"
        value={prompt}
      />
      {active ? (
        <Button leftSection={<StopIcon aria-hidden />} onClick={() => void onStop()}>
          Stop
        </Button>
      ) : (
        <Button
          disabled={!prompt.trim()}
          leftSection={<PaperPlaneTiltIcon aria-hidden />}
          onClick={() => void send()}
        >
          Send
        </Button>
      )}
    </Stack>
  )
}

function useConversation(projectId: string): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [error, setError] = useState<string | null>(null)

  const request = useCallback(async (input: ConversationRequest): Promise<void> => {
    setError(null)
    try {
      const reply = await window.api.conversations.request(input)
      if (reply.ok) setConversation(reply.conversation)
      else setError(reply.error)
    } catch {
      setError('Conversation controls are unavailable. Open this application in Electron.')
    }
  }, [])

  useEffect(() => {
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.projectId === projectId) setConversation(next)
    })
    const initial = setTimeout(() => void request({ action: 'read', projectId }), 0)
    return () => {
      clearTimeout(initial)
      unsubscribe()
    }
  }, [projectId, request])

  return {
    active: isConversationTurnActive(conversation?.turns.at(-1)),
    conversation,
    error,
    send: (prompt) =>
      request(
        conversation
          ? { action: 'send', conversationId: conversation.id, prompt }
          : { action: 'send', projectId, prompt }
      ),
    stop: () =>
      conversation
        ? request({ action: 'stop', conversationId: conversation.id })
        : Promise.resolve()
  }
}

export default function ConversationView({
  onBack,
  project
}: ConversationViewProps): React.JSX.Element {
  const { active, conversation, error, send, stop } = useConversation(project.id)

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <BackButton onClick={onBack}>View Project Board</BackButton>
        <Title order={1} style={{ color: project.color }}>
          {project.name} Conversation
        </Title>
        <Stack aria-live="polite">
          {conversation?.turns.map((turn) => (
            <Turn key={turn.id} turn={turn} />
          ))}
        </Stack>
        {error && <Text role="alert">{error}</Text>}
        <Composer active={active} onSend={send} onStop={stop} />
      </Stack>
    </main>
  )
}
