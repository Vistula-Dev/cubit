import { Button, Group, Select, Stack, Text, TextInput } from '@mantine/core'
import { useState } from 'react'
import type { GitHubReply } from '../../../../shared/integrations/github/contracts'
import {
  githubButtonClass,
  githubInputClasses,
  useGitHubAction,
  useGitHubResource
} from './useGitHub'

function RepositoryFields({
  reply,
  remote,
  baseBranch,
  setRemote,
  setBaseBranch
}: {
  reply: Extract<GitHubReply, { ok: true }>
  remote: string | null
  baseBranch: string
  setRemote: (value: string | null) => void
  setBaseBranch: (value: string) => void
}): React.JSX.Element {
  return (
    <>
      <Select
        label="GitHub push remote"
        classNames={{
          ...githubInputClasses,
          dropdown: '!bg-background !text-foreground',
          option: '!text-foreground'
        }}
        value={remote}
        onChange={setRemote}
        data={(reply.remotes ?? []).map((remote) => ({
          value: remote.name,
          label: `${remote.name} · ${remote.owner}/${remote.repository}`
        }))}
      />
      <TextInput
        label="Pull request target branch"
        placeholder="main"
        classNames={githubInputClasses}
        value={baseBranch}
        onChange={(event) => setBaseBranch(event.currentTarget.value)}
      />
    </>
  )
}

interface RepositoryBindingFormProps {
  projectId: string
  reply: Extract<GitHubReply, { ok: true }>
  onSaved: () => void
}

function RepositoryBindingForm({
  projectId,
  reply,
  onSaved
}: RepositoryBindingFormProps): React.JSX.Element {
  const [remote, setRemote] = useState<string | null>(
    reply.binding?.remote ?? reply.remotes?.[0]?.name ?? null
  )
  const [baseBranch, setBaseBranch] = useState(reply.binding?.baseBranch ?? '')
  const action = useGitHubAction()
  const submit = async (unbind: boolean): Promise<void> => {
    const result = await action.run(
      unbind
        ? { action: 'unbind', projectId }
        : { action: 'bind', projectId, remote: remote!, baseBranch: baseBranch.trim() }
    )
    if (result.ok) onSaved()
  }
  return (
    <Stack gap="xs">
      <RepositoryFields
        reply={reply}
        remote={remote}
        baseBranch={baseBranch}
        setRemote={setRemote}
        setBaseBranch={setBaseBranch}
      />
      <Group>
        <Button
          className={githubButtonClass}
          disabled={action.busy || !remote || !baseBranch.trim()}
          onClick={() => void submit(false)}
        >
          {reply.binding ? 'Update repository connection' : 'Connect repository'}
        </Button>
        <Button
          className={githubButtonClass}
          disabled={action.busy || !reply.binding}
          onClick={() => void submit(true)}
        >
          Disconnect repository
        </Button>
      </Group>
      {action.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  )
}

export function GitHubProjectSettings({ projectId }: { projectId: string }): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({ action: 'project', projectId })
  return (
    <Stack component="section" aria-label="Project GitHub connection" gap="xs">
      <Text fw={600}>GitHub repository</Text>
      <Text size="sm">
        Check GitHub CLI under Settings → Integrations, then choose this Project’s GitHub repository
        and target branch.
      </Text>
      {!reply ? (
        <Text>Loading repository connection…</Text>
      ) : !reply.ok ? (
        <Text role="alert">{reply.error}</Text>
      ) : (
        <>
          {reply.binding && (
            <Text size="sm">
              Connected: {reply.binding.owner}/{reply.binding.repository} →{' '}
              {reply.binding.baseBranch}
            </Text>
          )}
          {!reply.remotes?.length && (
            <Text>
              No supported GitHub push remote found. Add a github.com HTTPS or SSH remote to this
              repository.
            </Text>
          )}
          <RepositoryBindingForm
            key={JSON.stringify([projectId, reply.binding, reply.remotes])}
            projectId={projectId}
            reply={reply}
            onSaved={refresh}
          />
        </>
      )}
      <Button className={githubButtonClass} onClick={() => void refresh()}>
        Refresh connection
      </Button>
    </Stack>
  )
}
