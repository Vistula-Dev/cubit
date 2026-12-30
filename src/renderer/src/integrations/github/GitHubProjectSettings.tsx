import { Button, Group, NumberInput, Select, Stack, Text, Tooltip } from '@mantine/core'
import { ArrowClockwiseIcon, XIcon } from '@phosphor-icons/react'
import { useId, useRef, useState } from 'react'
import { FieldAction, FieldHeader } from '../../components/FieldHeader'
import { GitHubAccountDetails } from './GitHubAccountSettings'
import {
  DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES,
  githubMergeMethods,
  type GitHubReply
} from '../../../../shared/integrations/github/contracts'
import { githubMergeMethodLabels } from '../../../../shared/integrations/github/mergeReadiness'
import { SettingSwitch } from '../../components/SettingSwitch'
import { useGitHubResource } from './useGitHub'
import { useGitHubRepository } from './useGitHubRepository'
import { useGitHubProjectForm } from './useGitHubProjectForm'
import { buttonClass, inputClasses, secondaryClass } from '../../components/controlClasses'

type ProjectReply = Extract<GitHubReply<'project'>, { ok: true }>
type RepositoryForm = ReturnType<typeof useGitHubProjectForm>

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
      <Button className={secondaryClass} onClick={() => void discovery.refresh()}>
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
        classNames={inputClasses}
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
  const { discovery, mergeMethod } = form
  const allowed = discovery.mergeOptions?.methods ?? githubMergeMethods
  return (
    <Stack gap="xs">
      <FieldHeader
        id={id}
        label="Default merge method"
        description="Preselected by the merge button and used by auto-merge. Only methods that the repository allows can be chosen."
        onReset={() => form.selectMergeMethod('squash')}
        resetDisabled={form.busy || mergeMethod === 'squash' || !allowed.includes('squash')}
      />
      <Select
        id={id}
        aria-label="Default merge method"
        allowDeselect={false}
        classNames={inputClasses}
        data={githubMergeMethods.map((method) => ({
          value: method,
          label: githubMergeMethodLabels[method],
          disabled: !allowed.includes(method)
        }))}
        value={mergeMethod}
        onChange={(value) => value && form.selectMergeMethod(value)}
        disabled={form.busy || discovery.loading || Boolean(discovery.error)}
      />
    </Stack>
  )
}

function PushTimeoutField({ form }: { form: RepositoryForm }): React.JSX.Element {
  const id = useId()
  const [value, setValue] = useState<number | string>(form.pushTimeoutMinutes)
  return (
    <Stack gap="xs">
      <FieldHeader
        id={id}
        label="Push timeout"
        description="Maximum time for a GitHub push, including push hooks (1–15 minutes)."
        onReset={() => {
          setValue(DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES)
          form.setPushTimeoutMinutes(DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES)
        }}
        resetDisabled={form.busy || form.pushTimeoutMinutes === DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES}
      />
      <NumberInput
        id={id}
        aria-label="Push timeout (minutes)"
        classNames={inputClasses}
        min={1}
        max={15}
        allowDecimal={false}
        clampBehavior="none"
        value={value}
        onChange={setValue}
        onBlur={(event) => {
          const input = event.currentTarget.value.trim()
          const parsed = Number(input)
          const next =
            input && Number.isInteger(parsed)
              ? Math.min(15, Math.max(1, parsed))
              : form.pushTimeoutMinutes
          setValue(next)
          form.setPushTimeoutMinutes(next)
        }}
        disabled={form.busy}
      />
    </Stack>
  )
}

function AutoMergeField({ form }: { form: RepositoryForm }): React.JSX.Element {
  const id = useId()
  const label = 'Auto-merge after successful Review'
  // Without repository support, an enabled setting can still be turned off.
  const unavailable = !form.discovery.mergeOptions?.autoMergeAllowed && !form.autoMerge
  return (
    <Stack gap="xs">
      <FieldHeader
        id={id}
        label={label}
        description="Enable GitHub auto-merge on pull requests opened after a successful Review. GitHub merges once required checks and reviewers pass."
      />
      <Tooltip
        label="Turn on “Allow auto-merge” in the GitHub repository settings first."
        disabled={!unavailable}
      >
        <span className="self-start">
          <SettingSwitch
            id={id}
            label={label}
            checked={form.autoMerge}
            disabled={form.busy || unavailable}
            onChange={form.setAutoMerge}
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
        classNames={inputClasses}
        value={form.remote}
        onChange={form.selectRemote}
        allowDeselect={false}
        searchable
        disabled={form.busy}
        placeholder="Choose a repository"
        data={reply.remotes.map(({ name, owner, repository }) => ({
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
      {!reply.remotes.length && (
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
          <PushTimeoutField form={form} />
        </>
      ) : (
        <Text size="sm">Choose a repository to load its branches.</Text>
      )}
      {!autoSave && (
        <Button
          className={buttonClass}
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
  const remotes = reply.remotes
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
  reply: GitHubReply<'project'> | null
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
          <Button className={secondaryClass} onClick={onRetry}>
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
