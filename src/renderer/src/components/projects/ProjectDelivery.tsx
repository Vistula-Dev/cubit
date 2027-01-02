import { Radio, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import type { Project } from '../../../../shared/projects'
import { GitHubLookupError } from '../../integrations/github/GitHubLookupError'
import { connectedGitHubBinding, useGitHubResource } from '../../integrations/github/useGitHub'
import type { EditProject } from './useProjectSection'

function useDeliverySave(
  project: Project,
  onEdit: EditProject
): {
  busy: boolean
  pending: Project['delivery']
  error: string | null
  select: (value: string) => Promise<void>
} {
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Project['delivery']>()
  const [error, setError] = useState<string | null>(null)
  const select = async (value: string): Promise<void> => {
    if (value !== 'local' && value !== 'github') return
    setPending(value)
    setBusy(true)
    const result = await onEdit({ delivery: value }, { delivery: project.delivery }).catch(() => ({
      ok: false as const,
      error: 'Delivery could not be saved. Try again.'
    }))
    setError(result.ok ? null : result.error)
    setBusy(false)
    setPending(undefined)
  }
  return { busy, pending, error, select }
}

function DeliveryOptions({
  connection,
  checked
}: {
  connection: string | null
  checked: boolean
}): React.JSX.Element {
  return (
    <>
      <Radio
        value="local"
        label="Merge locally"
        description="Merge reviewed work into its source branch on this computer"
        classNames={{ label: '!text-foreground', description: '!text-foreground-secondary' }}
      />
      <Radio
        value="github"
        label="GitHub pull request"
        description={`Work is complete when the pull request merges on GitHub${connection ? ` · ${connection}` : checked ? ' · Repository not connected' : ''}`}
        classNames={{ label: '!text-foreground', description: '!text-foreground-secondary' }}
      />
      <Text size="xs" className="!text-foreground-secondary">
        Changes affect every Work Item that is not finished.
      </Text>
    </>
  )
}

export function ProjectDelivery({
  project,
  onEdit
}: {
  project: Project
  onEdit: EditProject
}): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({ action: 'project', projectId: project.id })
  const { busy, pending, error, select } = useDeliverySave(project, onEdit)
  const binding = connectedGitHubBinding(reply)
  const connection = binding ? `${binding.owner}/${binding.repository}` : null
  return (
    <Radio.Group
      label="Delivery"
      value={pending ?? project.delivery ?? ''}
      onChange={(value) => void select(value)}
      classNames={{ label: '!text-foreground' }}
    >
      <Stack gap="sm" mt="xs">
        {!project.delivery && (
          <Text size="sm" className="!text-foreground-secondary">
            Choose delivery{connection ? ` · Connected to ${connection}` : ''}
          </Text>
        )}
        <fieldset disabled={busy} className="contents">
          <DeliveryOptions connection={connection} checked={!!reply?.ok} />
        </fieldset>
        {error && (
          <Text size="xs" role="alert" className="!text-danger">
            {error}
          </Text>
        )}
        {reply && !reply.ok && (
          <GitHubLookupError error={reply.error} onRetry={() => void refresh()} />
        )}
      </Stack>
    </Radio.Group>
  )
}
