import { Anchor, Badge, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { StageSuggestion as Suggestion } from '../../../../shared/integrations/taskSources/stageSuggestion'
import { useTaskSource } from './taskSourceContext'
import { taskSourceAPI } from './useTaskSourceControls'
import { kanbanColumns } from '../../models/kanban'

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
  return (
    <details>
      <summary className="cursor-pointer text-sm text-foreground-secondary hover:text-foreground">
        Show evidence
      </summary>
      <Stack gap={4} className="mt-2 border-l border-foreground-secondary/30 pl-3">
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
      <Text size="sm" role="status" className="!text-foreground-secondary">
        {result === null
          ? 'Could not check the suggested stage.'
          : 'Checking GitHub for related work…'}
      </Text>
    )
  return (
    <Stack
      gap="xs"
      aria-live="polite"
      className="rounded border border-foreground-secondary/30 bg-background-secondary p-3 [overflow-wrap:anywhere]"
    >
      {result.stage && (
        <div>
          <Text size="xs" fw={600} className="!text-foreground-secondary">
            Suggested stage
          </Text>
          <Badge
            className="!text-foreground !normal-case"
            style={{
              backgroundColor: kanbanColumns.find((column) => column.name === result.stage)?.color
            }}
          >
            {result.stage}
          </Badge>
          <Text size="sm" className="!text-foreground-secondary">
            {result.reason}
          </Text>
        </div>
      )}
      {result.unchecked.map((message) => (
        <Text key={message} size="sm" role="status">
          {message}
        </Text>
      ))}
      {(result.pullRequests.length > 0 || result.branches.length > 0) && (
        <Evidence result={result} />
      )}
    </Stack>
  )
}
