import { Anchor, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { StageSuggestion as Suggestion } from '../../../../shared/integrations/taskSources/stageSuggestion'
import { useTaskSource } from './taskSourceContext'
import { taskSourceAPI } from './useTaskSourceControls'

function Fact({ url, children }: { url: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <Anchor
      href={url}
      target="_blank"
      rel="noreferrer"
      size="sm"
      className="!text-foreground underline [overflow-wrap:anywhere]"
    >
      {children}
    </Anchor>
  )
}

function Evidence({ result }: { result: Suggestion }): React.JSX.Element {
  const { statusLabel } = useTaskSource()
  return (
    <details>
      <summary className="cursor-pointer text-sm text-foreground-secondary">Show evidence</summary>
      <Stack gap={4}>
        <Fact url={result.url}>
          {statusLabel}: {result.status}
        </Fact>
        {result.pullRequests.map((pr) => (
          <Fact key={pr.number} url={pr.url}>
            #{pr.number} {pr.title} · {pr.state}
          </Fact>
        ))}
        {result.branches.map((branch) => (
          <Fact key={branch.name} url={branch.url}>
            {branch.name} · {branch.commits} {branch.commits === 1 ? 'commit' : 'commits'} ahead
          </Fact>
        ))}
      </Stack>
    </details>
  )
}

export function StageSuggestion({
  projectId,
  taskId
}: {
  projectId: string
  taskId: string
}): React.JSX.Element {
  const { vendor } = useTaskSource()
  const [result, setResult] = useState<Suggestion | null>()
  useEffect(() => {
    let active = true
    void taskSourceAPI(vendor)
      .request({ action: 'suggestStage', projectId, taskId })
      .then((reply) => {
        if (active) setResult(reply.ok ? reply.suggestion : null)
      })
      .catch(() => {
        if (active) setResult(null)
      })
    return () => {
      active = false
    }
  }, [vendor, projectId, taskId])
  if (!result)
    return (
      <Text size="sm" role="status">
        {result === null
          ? 'Could not check the suggested stage.'
          : 'Checking GitHub for related work…'}
      </Text>
    )
  return (
    <Stack gap={4} aria-live="polite" className="[overflow-wrap:anywhere]">
      {result.stage && (
        <Text size="sm">
          <strong>Suggested: {result.stage}</strong>, because {result.reason}
        </Text>
      )}
      {result.unchecked.map((message) => (
        <Text key={message} size="sm">
          {message}
        </Text>
      ))}
      <Evidence result={result} />
    </Stack>
  )
}
