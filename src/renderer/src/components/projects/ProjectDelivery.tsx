import { Radio, Stack, Text } from '@mantine/core'
import { connectedGitHubBinding, useGitHubResource } from '../../integrations/github/useGitHub'
import type { ProjectEditor } from './useProjectEditor'
import { usePlaceTarget } from '../navigation/usePlaceTarget'

export function ProjectDelivery({
  projectId,
  editor
}: {
  projectId: string
  editor: ProjectEditor
}): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({ action: 'project', projectId })
  const target = usePlaceTarget<HTMLDivElement>({
    kind: 'projectSettings',
    projectId,
    section: 'delivery'
  })
  const binding = connectedGitHubBinding(reply)
  const connection = binding ? `${binding.owner}/${binding.repository}` : null
  return (
    <Radio.Group
      ref={target}
      label="Delivery"
      value={editor.draft.delivery ?? ''}
      onChange={(value) => {
        if (value !== 'local' && value !== 'github') return
        editor.update({ delivery: value })
        void editor.save()
      }}
      classNames={{ label: '!text-foreground' }}
    >
      <Stack gap="sm" mt="xs">
        {!editor.draft.delivery && (
          <Text size="sm" className="!text-foreground-secondary">
            Choose delivery{connection ? ` · Connected to ${connection}` : ''}
          </Text>
        )}
        <Radio
          value="local"
          label="Merge locally"
          description="Merge reviewed work into its source branch on this computer"
          classNames={{ label: '!text-foreground', description: '!text-foreground-secondary' }}
        />
        <Radio
          value="github"
          label="GitHub pull request"
          description={`Work is complete when the pull request merges on GitHub${connection ? ` · ${connection}` : reply?.ok ? ' · Repository not connected' : ''}`}
          classNames={{ label: '!text-foreground', description: '!text-foreground-secondary' }}
        />
        {reply && !reply.ok && (
          <Text size="xs" role="alert" className="!text-danger">
            Could not check GitHub: {reply.error}.{' '}
            <button type="button" className="underline" onClick={() => void refresh()}>
              Try again
            </button>
          </Text>
        )}
        <Text size="xs" className="!text-foreground-secondary">
          Changes affect every Work Item that is not finished.
        </Text>
      </Stack>
    </Radio.Group>
  )
}
