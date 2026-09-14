import { Button, Stack, Text, Textarea, Title } from '@mantine/core'
import { ArrowLeftIcon, PaperPlaneTiltIcon, StopIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { Conversation, ConversationTurn } from '../../../shared/conversations'
import type { Project } from '../models/Project'

interface ConversationViewProps {
  onBack: () => void
  project: Project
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

export default function ConversationView({
  onBack,
  project
}: ConversationViewProps): React.JSX.Element {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const active = ['starting', 'active'].includes(conversation?.turns.at(-1)?.status ?? '')

  useEffect(() => {
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.projectId === project.id) setConversation(next)
    })
    void window.api.conversations
      .request({ action: 'read', projectId: project.id })
      .then((reply) => {
        if (reply.ok) setConversation(reply.conversation)
        else setError(reply.error)
      })
      .catch(() =>
        setError('Conversation controls are unavailable. Open this application in Electron.')
      )
    return unsubscribe
  }, [project.id])

  const send = async (prompt: string): Promise<void> => {
    setError(null)
    try {
      const reply = await window.api.conversations.request(
        conversation
          ? { action: 'send', conversationId: conversation.id, prompt }
          : { action: 'send', projectId: project.id, prompt }
      )
      if (reply.ok) setConversation(reply.conversation)
      else setError(reply.error)
    } catch {
      setError('Conversation controls are unavailable. Open this application in Electron.')
    }
  }

  const stop = async (): Promise<void> => {
    if (!conversation) return
    try {
      const reply = await window.api.conversations.request({
        action: 'stop',
        conversationId: conversation.id
      })
      if (reply.ok) setConversation(reply.conversation)
      else setError(reply.error)
    } catch {
      setError('Conversation controls are unavailable. Open this application in Electron.')
    }
  }

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <Button
          className="w-fit self-start hover:!bg-background-secondary"
          leftSection={<ArrowLeftIcon aria-hidden />}
          onClick={onBack}
          style={{ color: 'var(--color-foreground)' }}
          variant="transparent"
        >
          View Project Board
        </Button>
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
