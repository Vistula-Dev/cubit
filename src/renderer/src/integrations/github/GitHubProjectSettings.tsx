import { Button, Group, Select, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { GitHubAccountDetails } from './GitHubAccountSettings'
import type { GitHubBinding, GitHubReply } from '../../../../shared/integrations/github/contracts'
import {
  githubButtonClass,
  githubSecondaryButtonClass,
  githubInputClasses,
  useGitHubAction,
  useGitHubResource
} from './useGitHub'
import { useGitHubRepository } from './useGitHubRepository'

type ProjectReply = Extract<GitHubReply, { ok: true }>
const selectClasses = {
  ...githubInputClasses,
  dropdown: '!bg-background !text-foreground',
  option: '!text-foreground'
}

interface RepositoryFormProps {
  projectId: string
  remote: string
  binding: GitHubBinding | null | undefined
  refreshVersion: number
  onSaved: (configured: boolean) => void
}

function BranchDiscoveryStatus({
  discovery
}: {
  discovery: ReturnType<typeof useGitHubRepository>
}): React.JSX.Element | null {
  if (discovery.loading) return <Text size="sm">Loading branches from GitHub…</Text>
  if (!discovery.error && discovery.branches.length) return null
  return (
    <Stack gap="xs">
      <Text size="sm" role="alert">
        {discovery.error ||
          'This repository has no branches yet. Create its first commit on GitHub, then retry.'}
      </Text>
      <Button className={githubSecondaryButtonClass} onClick={() => void discovery.refresh()}>
        Retry loading branches
      </Button>
    </Stack>
  )
}

function RepositoryBindingActions({
  busy,
  ready,
  connected,
  onSubmit
}: {
  busy: boolean
  ready: boolean
  connected: boolean
  onSubmit: (unbind: boolean) => Promise<void>
}): React.JSX.Element {
  return (
    <Group>
      <Button
        className={githubButtonClass}
        loading={busy}
        disabled={busy || !ready}
        onClick={() => void onSubmit(false)}
      >
        Save settings
      </Button>
      {connected && (
        <Button
          className={githubSecondaryButtonClass}
          disabled={busy}
          onClick={() => void onSubmit(true)}
        >
          Disconnect repository
        </Button>
      )}
    </Group>
  )
}

function TargetBranchFields({
  discovery,
  value,
  onChange,
  disabled
}: {
  discovery: ReturnType<typeof useGitHubRepository>
  value: string | null
  onChange: (value: string | null) => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <>
      <Select
        label="Pull request target branch"
        description="Pull requests merge your task’s working branch into this branch."
        searchable
        allowDeselect={false}
        nothingFoundMessage="No matching branches"
        classNames={selectClasses}
        data={discovery.branches}
        placeholder={discovery.loading ? 'Loading branches…' : 'Choose an existing branch'}
        value={value}
        onChange={onChange}
        disabled={disabled || discovery.loading || Boolean(discovery.error)}
      />
      {discovery.defaultBranch && !discovery.error && (
        <Text size="xs" className="!text-foreground-secondary">
          Repository default: {discovery.defaultBranch}
        </Text>
      )}
      {value && !discovery.loading && !discovery.error && !discovery.branches.includes(value) && (
        <Text size="sm" role="alert">
          The saved target branch “{value}” is no longer available. Choose an existing branch.
        </Text>
      )}
      <BranchDiscoveryStatus discovery={discovery} />
    </>
  )
}

function RepositoryTargetForm({
  projectId,
  remote,
  binding,
  refreshVersion,
  onSaved
}: RepositoryFormProps): React.JSX.Element {
  const discovery = useGitHubRepository(projectId, remote, refreshVersion)
  const [selection, setSelection] = useState<string | null>(
    binding?.remote === remote ? binding.baseBranch : null
  )
  const baseBranch = selection ?? discovery.defaultBranch
  const action = useGitHubAction()
  const ready =
    !discovery.loading &&
    !discovery.error &&
    Boolean(baseBranch && discovery.branches.includes(baseBranch))
  const submit = async (unbind: boolean): Promise<void> => {
    const result = await action.run(
      unbind
        ? { action: 'unbind', projectId }
        : { action: 'bind', projectId, remote, baseBranch: baseBranch! }
    )
    if (result.ok) onSaved(!unbind)
  }
  return (
    <Stack gap="sm">
      <TargetBranchFields
        discovery={discovery}
        value={baseBranch}
        onChange={setSelection}
        disabled={action.busy}
      />
      <RepositoryBindingActions
        busy={action.busy}
        ready={ready}
        connected={Boolean(binding)}
        onSubmit={submit}
      />
      {action.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  )
}

function RepositorySelect({
  reply,
  remote,
  onChange
}: {
  reply: ProjectReply
  remote: string | null
  onChange: (remote: string | null) => void
}): React.JSX.Element {
  const remotes = reply.remotes ?? []
  return (
    <Select
      label="Repository"
      description={
        remotes.length === 1
          ? 'Detected from this Project’s Git repository.'
          : 'Choose the repository this Project should publish to.'
      }
      classNames={selectClasses}
      value={remote}
      onChange={onChange}
      allowDeselect={false}
      searchable
      placeholder="Choose a repository"
      data={remotes.map(({ name, owner, repository }) => ({
        value: name,
        label: `${owner}/${repository} · ${name}`
      }))}
    />
  )
}

function RepositorySettingsForm({
  projectId,
  reply,
  refreshVersion,
  onSaved
}: {
  projectId: string
  reply: ProjectReply
  refreshVersion: number
  onSaved: (configured: boolean) => void
}): React.JSX.Element {
  const remotes = reply.remotes ?? []
  const [remote, setRemote] = useState<string | null>(
    reply.binding?.remote ?? (remotes.length === 1 ? remotes[0].name : null)
  )
  return (
    <Stack gap="sm">
      <RepositorySelect reply={reply} remote={remote} onChange={setRemote} />
      {!remotes.length && (
        <Text size="sm" role="alert">
          No GitHub repository was detected. Add a github.com remote to this Project, then use
          Refresh above.
        </Text>
      )}
      {remote ? (
        <RepositoryTargetForm
          key={`${projectId}:${remote}`}
          projectId={projectId}
          remote={remote}
          binding={reply.binding}
          refreshVersion={refreshVersion}
          onSaved={onSaved}
        />
      ) : (
        <Text size="sm">Choose a repository to load its branches.</Text>
      )}
    </Stack>
  )
}

interface ProjectSettingsProps {
  projectId: string
  onConfigured?: () => void
}

function ProjectRepositorySettings({
  projectId,
  reply,
  refreshVersion,
  onSaved,
  onRetry
}: {
  projectId: string
  reply: GitHubReply | null
  refreshVersion: number
  onSaved: (configured: boolean) => void
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Stack gap="sm" className="border-t border-foreground-secondary/20 pt-4">
      <Text size="sm" fw={600}>
        Pull request destination
      </Text>
      <Text size="sm" className="!text-foreground-secondary">
        Choose a destination once for all tasks in this Project.
      </Text>
      {!reply ? (
        <Text>Detecting this Project’s repository…</Text>
      ) : !reply.ok ? (
        <>
          <Text role="alert">{reply.error}</Text>
          <Button className={githubSecondaryButtonClass} onClick={onRetry}>
            Retry repository detection
          </Button>
        </>
      ) : (
        <RepositorySettingsForm
          key={JSON.stringify([projectId, reply.binding, reply.remotes])}
          projectId={projectId}
          reply={reply}
          refreshVersion={refreshVersion}
          onSaved={onSaved}
        />
      )}
    </Stack>
  )
}

export function GitHubProjectSettings({
  projectId,
  onConfigured
}: ProjectSettingsProps): React.JSX.Element {
  const account = useGitHubResource({ action: 'account' }, 60000)
  const { reply, refresh } = useGitHubResource({ action: 'project', projectId })
  const [refreshVersion, setRefreshVersion] = useState(0)
  const reload = (): void => {
    setRefreshVersion((value) => value + 1)
    void refresh()
  }
  const saved = (configured: boolean): void => {
    void refresh()
    if (configured) onConfigured?.()
  }
  return (
    <Stack component="section" aria-label="Project GitHub connection" gap="md">
      <GitHubAccountDetails {...account} onRefresh={reload} />
      {account.reply?.ok && account.reply.account && (
        <ProjectRepositorySettings
          projectId={projectId}
          reply={reply}
          refreshVersion={refreshVersion}
          onSaved={saved}
          onRetry={reload}
        />
      )}
    </Stack>
  )
}
