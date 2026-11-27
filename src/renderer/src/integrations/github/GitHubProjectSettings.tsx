import { Button, Group, Select, Stack, Switch, Text, Tooltip } from '@mantine/core'
import {
  githubMergeMethods,
  type GitHubMergeMethod
} from '../../../../shared/integrations/github/contracts'
import { githubMergeMethodLabels } from '../../../../shared/integrations/github/mergeReadiness'
import { ArrowClockwiseIcon, XIcon } from '@phosphor-icons/react'
import { useId, useRef, useState } from 'react'
import { FieldAction, FieldHeader } from '../../components/FieldHeader'
import { GitHubAccountDetails } from './GitHubAccountSettings'
import type { GitHubReply } from '../../../../shared/integrations/github/contracts'
import {
  githubButtonClass,
  githubSecondaryButtonClass,
  githubInputClasses,
  useGitHubResource
} from './useGitHub'
import { useGitHubRepository } from './useGitHubRepository'
import { useGitHubProjectForm } from './useGitHubProjectForm'

type ProjectReply = Extract<GitHubReply, { ok: true }>
type RepositoryForm = ReturnType<typeof useGitHubProjectForm>
const selectClasses = {
  ...githubInputClasses,
  dropdown: '!bg-background !text-foreground',
  option: '!text-foreground'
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

function TargetBranchStatus({ form }: { form: RepositoryForm }): React.JSX.Element {
  const { baseBranch, discovery } = form
  return (
    <>
      {discovery.defaultBranch && !discovery.error && (
        <Text size="xs" className="!text-foreground-secondary">
          Repository default: {discovery.defaultBranch}
        </Text>
      )}
      {baseBranch &&
        !discovery.loading &&
        !discovery.error &&
        !discovery.branches.includes(baseBranch) && (
          <Text size="sm" role="alert">
            The saved target branch is no longer available. Choose an existing branch.
          </Text>
        )}
      <BranchDiscoveryStatus discovery={discovery} />
    </>
  )
}

function TargetBranchFields({ form }: { form: RepositoryForm }): React.JSX.Element {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const { discovery, baseBranch } = form
  return (
    <Stack gap="xs">
      <FieldHeader
        id={id}
        label="Pull request target branch"
        description={`Pull requests merge the Work Item branch into this branch. Repository default: ${discovery.defaultBranch ?? 'unavailable'}.`}
        onReset={() => {
          form.selectBranch(discovery.defaultBranch)
          input.current?.focus()
        }}
        resetDisabled={
          form.busy ||
          !discovery.defaultBranch ||
          baseBranch === discovery.defaultBranch ||
          Boolean(discovery.error)
        }
      />
      <Select
        ref={input}
        id={id}
        aria-label="Pull request target branch"
        searchable
        allowDeselect={false}
        nothingFoundMessage="No matching branches"
        classNames={selectClasses}
        data={discovery.branches}
        placeholder={discovery.loading ? 'Loading branches...' : 'Choose an existing branch'}
        value={baseBranch}
        onChange={form.selectBranch}
        disabled={form.busy || discovery.loading || Boolean(discovery.error)}
      />
      <TargetBranchStatus form={form} />
    </Stack>
  )
}

function MergeMethodField({ form }: { form: RepositoryForm }): React.JSX.Element {
  const id = useId()
  const allowed = form.discovery.mergeOptions?.methods ?? githubMergeMethods
  return (
    <Stack gap="xs">
      <FieldHeader
        id={id}
        label="Default merge method"
        description="Preselected by the Merge button and used by auto-merge. Only methods the repository allows can be chosen."
        onReset={() => form.selectMergeMethod('squash')}
        resetDisabled={form.busy || form.mergeMethod === 'squash' || !allowed.includes('squash')}
      />
      <Select
        id={id}
        aria-label="Default merge method"
        allowDeselect={false}
        classNames={selectClasses}
        data={githubMergeMethods.map((method) => ({
          value: method,
          label: githubMergeMethodLabels[method],
          disabled: !allowed.includes(method)
        }))}
        value={form.mergeMethod}
        onChange={(value) => value && form.selectMergeMethod(value as GitHubMergeMethod)}
        disabled={form.busy || form.discovery.loading || Boolean(form.discovery.error)}
      />
    </Stack>
  )
}

function AutoMergeField({ form }: { form: RepositoryForm }): React.JSX.Element {
  const id = useId()
  const allowed = form.discovery.mergeOptions?.autoMergeAllowed === true
  return (
    <Stack gap="xs">
      <FieldHeader
        id={id}
        label="Auto-merge after successful Review"
        description="Enable GitHub auto-merge on pull requests opened after a successful Review. GitHub merges once required checks and reviewers pass."
      />
      <Tooltip
        label="Turn on “Allow auto-merge” in the GitHub repository settings first."
        disabled={allowed || form.autoMerge}
      >
        <span className="self-start">
          <Switch
            id={id}
            aria-label="Auto-merge after successful Review"
            checked={form.autoMerge}
            disabled={form.busy || (!allowed && !form.autoMerge)}
            onChange={(event) => form.setAutoMerge(event.currentTarget.checked)}
            styles={{
              track: {
                backgroundColor: form.autoMerge
                  ? 'var(--color-foreground-secondary)'
                  : 'var(--color-background-secondary)',
                borderColor: 'var(--color-foreground-secondary)'
              },
              thumb: { backgroundColor: 'var(--color-foreground)' }
            }}
          />
        </span>
      </Tooltip>
    </Stack>
  )
}

function RepositoryDropdown({
  id,
  reply,
  form
}: {
  id: string
  reply: ProjectReply
  form: RepositoryForm
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap" align="center">
      <Select
        id={id}
        aria-label="Repository"
        className="min-w-0 flex-1"
        classNames={selectClasses}
        value={form.remote}
        onChange={form.selectRemote}
        allowDeselect={false}
        searchable
        disabled={form.busy}
        placeholder="Choose a repository"
        data={(reply.remotes ?? []).map(({ name, owner, repository }) => ({
          value: name,
          label: `${owner}/${repository} · ${name}`
        }))}
      />
      <FieldAction
        label="Disconnect repository"
        disabled={form.busy || !reply.binding}
        onClick={() => void form.disconnect()}
      >
        <XIcon size={18} aria-hidden />
      </FieldAction>
    </Group>
  )
}

function RepositorySelect({
  reply,
  form,
  onRefresh
}: {
  reply: ProjectReply
  form: RepositoryForm
  onRefresh: () => void
}): React.JSX.Element {
  const id = useId()
  return (
    <Stack gap="xs">
      <FieldHeader
        id={id}
        label="Repository"
        description="Choose the GitHub repository this Project should publish to. The destination applies to all Work Items in this Project."
      >
        <FieldAction label="Refresh repositories" onClick={onRefresh} disabled={form.busy}>
          <ArrowClockwiseIcon size={16} aria-hidden />
        </FieldAction>
      </FieldHeader>
      <RepositoryDropdown id={id} reply={reply} form={form} />
    </Stack>
  )
}

function RepositoryFormControls({
  form,
  reply,
  onRefresh,
  autoSave
}: {
  form: RepositoryForm
  reply: ProjectReply
  onRefresh: () => void
  autoSave: boolean
}): React.JSX.Element {
  return (
    <>
      <RepositorySelect reply={reply} form={form} onRefresh={onRefresh} />
      {!reply.remotes?.length && (
        <Text size="sm" role="alert">
          No GitHub repository was detected. Add a github.com remote to this Project, then refresh
          repositories.
        </Text>
      )}
      {form.remote ? (
        <>
          <TargetBranchFields form={form} />
          <MergeMethodField form={form} />
          <AutoMergeField form={form} />
        </>
      ) : (
        <Text size="sm">Choose a repository to load its branches.</Text>
      )}
      {!autoSave && (
        <Button
          className={githubButtonClass}
          loading={form.busy}
          disabled={form.busy || !form.ready}
          onClick={() => void form.save(true)}
        >
          Save settings
        </Button>
      )}
      {form.error && <Text role="alert">{form.error}</Text>}
    </>
  )
}

interface RepositorySettingsFormProps {
  projectId: string
  reply: ProjectReply
  refreshVersion: number
  onSaved: (configured: boolean) => void
  onRefresh: () => void
  autoSave: boolean
}

function RepositorySettingsForm({
  projectId,
  reply,
  refreshVersion,
  onSaved,
  onRefresh,
  autoSave
}: RepositorySettingsFormProps): React.JSX.Element {
  const remotes = reply.remotes ?? []
  const form = useGitHubProjectForm({
    projectId,
    binding: reply.binding,
    initialRemote:
      reply.binding?.remote ?? (!autoSave && remotes.length === 1 ? remotes[0].name : null),
    refreshVersion,
    onSaved
  })
  return (
    <Stack
      gap="sm"
      onBlur={(event) => {
        if (autoSave && !form.busy && !event.currentTarget.contains(event.relatedTarget))
          form.requestSave()
      }}
    >
      <RepositoryFormControls form={form} reply={reply} onRefresh={onRefresh} autoSave={autoSave} />
    </Stack>
  )
}

interface ProjectSettingsProps {
  projectId: string
  onConfigured?: () => void
  showAccount?: boolean
}

interface ProjectRepositorySettingsProps {
  projectId: string
  reply: GitHubReply | null
  refreshVersion: number
  onSaved: (configured: boolean) => void
  onRetry: () => void
  showAccount: boolean
}

function ProjectRepositorySettings({
  projectId,
  reply,
  refreshVersion,
  onSaved,
  onRetry,
  showAccount
}: ProjectRepositorySettingsProps): React.JSX.Element {
  return (
    <Stack
      gap="sm"
      className={showAccount ? 'border-t border-foreground-secondary/20 pt-4' : undefined}
    >
      <Text size="sm" fw={600}>
        Pull request destination
      </Text>
      {!reply ? (
        <Text>Detecting this Project repository...</Text>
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
          onRefresh={onRetry}
          autoSave={!showAccount}
        />
      )}
    </Stack>
  )
}

export function GitHubProjectSettings({
  projectId,
  onConfigured,
  showAccount = true
}: ProjectSettingsProps): React.JSX.Element {
  const account = useGitHubResource({ action: 'account' }, 60000, showAccount)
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
      {showAccount && <GitHubAccountDetails {...account} onRefresh={reload} />}
      {(!showAccount || (account.reply?.ok && account.reply.account)) && (
        <ProjectRepositorySettings
          projectId={projectId}
          reply={reply}
          refreshVersion={refreshVersion}
          onSaved={saved}
          onRetry={reload}
          showAccount={showAccount}
        />
      )}
    </Stack>
  )
}
