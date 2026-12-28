import { Button, Menu, Stack, Text, Tooltip } from '@mantine/core'
import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import type {
  GitHubMergeMethod,
  GitHubPullRequest,
  GitHubPullRequestRequirements,
  GitHubReply,
  GitHubRequest
} from '../../../../shared/integrations/github/contracts'
import {
  autoMergeBlocker,
  githubMergeMethodLabels,
  mergeBlocker
} from '../../../../shared/integrations/github/mergeReadiness'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import { PullRequestRequirementList } from './PullRequestRequirementList'
import { useGitHubAction } from './useGitHub'
import type { GitHubWorkItemScope } from './useGitHubWorkItem'

type MergeOptions = NonNullable<Extract<GitHubReply<'syncWorkItem'>, { ok: true }>['merge']>

type MergeRequest = Extract<GitHubRequest, { action: 'mergePullRequest' | 'setAutoMerge' }>

interface MergeActionProps {
  pr: GitHubPullRequest
  options: MergeOptions
  busy: boolean
}

/** Says why the button inside is disabled. */
function Explained({
  reason,
  children
}: {
  reason: string | null
  children: ReactNode
}): React.JSX.Element {
  return (
    <Tooltip label={reason} disabled={!reason} multiline w={260}>
      <span className="flex">{children}</span>
    </Tooltip>
  )
}

function MergeMethodMenu({
  methods,
  selected,
  disabled,
  onSelect
}: {
  methods: GitHubMergeMethod[]
  selected: GitHubMergeMethod | undefined
  disabled: boolean
  onSelect: (method: GitHubMergeMethod) => void
}): React.JSX.Element {
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <Button
          aria-label="Choose merge method"
          className={`${buttonClass} !border-l !border-background/30 !px-2`}
          disabled={disabled}
        >
          <CaretDownIcon size={14} />
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary !border-foreground-secondary/20">
        {methods.map((method) => (
          <Menu.Item
            key={method}
            className="!text-foreground hover:!bg-background"
            leftSection={method === selected ? <CheckIcon size={14} /> : <span className="w-3.5" />}
            onClick={() => onSelect(method)}
          >
            {githubMergeMethodLabels[method]}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

function MergeButton({
  pr,
  options: { methods, defaultMethod },
  busy,
  onMerge
}: MergeActionProps & { onMerge: (method: GitHubMergeMethod) => void }): React.JSX.Element {
  const [choice, setChoice] = useState<GitHubMergeMethod>(defaultMethod)
  const method = methods.includes(choice) ? choice : methods.at(0)
  const reason = !method
    ? 'This repository allows no merge method that Cubit can use.'
    : pr.autoMerge
      ? 'Auto-merge is enabled. Cancel it to merge now.'
      : mergeBlocker(pr)
  const disabled = busy || Boolean(reason)
  return (
    <Explained reason={reason}>
      <Button.Group aria-label="Merge pull request" className="flex-1">
        <Button
          className={`${buttonClass} flex-1`}
          disabled={disabled}
          loading={busy}
          onClick={() => method && onMerge(method)}
        >
          {method ? githubMergeMethodLabels[method] : 'Merge'}
        </Button>
        <MergeMethodMenu
          methods={methods}
          selected={method}
          disabled={disabled || methods.length < 2}
          onSelect={setChoice}
        />
      </Button.Group>
    </Explained>
  )
}

function AutoMergeButton({
  pr,
  options,
  busy,
  onToggle
}: MergeActionProps & { onToggle: (enabled: boolean) => void }): React.JSX.Element {
  const reason = autoMergeBlocker(pr, options, options.reviewedCommit)
  return (
    <Explained reason={reason}>
      <Button
        className={`${secondaryClass} flex-1`}
        disabled={busy || Boolean(reason)}
        onClick={() => onToggle(!pr.autoMerge)}
      >
        {pr.autoMerge ? 'Cancel auto-merge' : 'Enable auto-merge'}
      </Button>
    </Explained>
  )
}

function MergeStatus({
  pr,
  error,
  message
}: {
  pr: GitHubPullRequest
  error: string | null
  message: string | null
}): React.JSX.Element | null {
  if (error)
    return (
      <Text size="xs" role="alert">
        {error}
      </Text>
    )
  const status = pr.autoMerge
    ? 'Auto-merge is enabled. GitHub merges once required checks and reviewers pass.'
    : message
  return status ? (
    <Text size="xs" role="status" className="!text-foreground-secondary">
      {status}
    </Text>
  ) : null
}

/** Merges an open pull request, now or once GitHub's requirements pass. */
export function GitHubMergeControls({
  scope,
  pr,
  options,
  requirements,
  refresh
}: {
  scope: GitHubWorkItemScope
  pr: GitHubPullRequest
  options: MergeOptions
  requirements?: GitHubPullRequestRequirements
  refresh: () => Promise<void>
}): React.JSX.Element {
  const { busy, error, run } = useGitHubAction()
  const [message, setMessage] = useState<string | null>(null)
  const target = { ...scope, headCommit: pr.headCommit }
  const finish = async (action: ReturnType<typeof run<MergeRequest>>): Promise<void> => {
    setMessage(null)
    const reply = await action
    if (reply) setMessage(reply.message)
    await refresh()
  }
  return (
    <Stack gap={4}>
      <div className="flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:basis-40">
        <MergeButton
          pr={pr}
          options={options}
          busy={busy}
          onMerge={(method) => void finish(run({ ...target, action: 'mergePullRequest', method }))}
        />
        <AutoMergeButton
          pr={pr}
          options={options}
          busy={busy}
          onToggle={(enabled) => void finish(run({ ...target, action: 'setAutoMerge', enabled }))}
        />
      </div>
      <MergeStatus pr={pr} error={error} message={message} />
      <PullRequestRequirementList requirements={requirements} pullRequestUrl={pr.url} />
    </Stack>
  )
}
