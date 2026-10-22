import { Accordion, Badge, Group, Stack, Text } from '@mantine/core'
import {
  CaretDownIcon,
  GitBranchIcon,
  GitCommitIcon,
  BookBookmarkIcon
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import type {
  GitHubCommit,
  GitHubCommitFile,
  GitHubPreview
} from '../../../../shared/integrations/github/contracts'
import { DiffCounts } from '../../components/DiffCounts'

function SummaryDetail({
  icon,
  children
}: {
  icon: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      <span className="shrink-0" aria-hidden="true">
        {icon}
      </span>
      <Text size="sm" className="min-w-0 break-all">
        {children}
      </Text>
    </Group>
  )
}

function CommitFile({ file }: { file: GitHubCommitFile }): React.JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs">
      <Text size="sm" className="min-w-0 break-all">
        {file.path}
      </Text>
      {file.added === null || file.removed === null ? (
        <Text size="xs" className="shrink-0 !text-foreground-secondary">
          Binary
        </Text>
      ) : (
        <DiffCounts added={file.added} removed={file.removed} />
      )}
    </Group>
  )
}

function CommitHeader({ commit }: { commit: GitHubCommit }): React.JSX.Element {
  const binary = commit.files.filter((file) => file.added === null || file.removed === null).length
  const added = commit.files.reduce((sum, file) => sum + (file.added ?? 0), 0)
  const removed = commit.files.reduce((sum, file) => sum + (file.removed ?? 0), 0)
  return (
    <Group wrap="nowrap" gap="xs">
      <Badge className="shrink-0 !bg-foreground-secondary/20 !text-foreground !normal-case">
        {commit.hash.slice(0, 7)}
      </Badge>
      <Text size="sm" fw={600} truncate="end" title={commit.title} className="min-w-0 flex-1">
        {commit.title}
      </Text>
      <Text size="xs" className="shrink-0">
        {commit.files.length} {commit.files.length === 1 ? 'file' : 'files'}
      </Text>
      <DiffCounts added={added} removed={removed} />
      {binary > 0 && (
        <Text size="xs" className="shrink-0 !text-foreground-secondary">
          {binary} binary
        </Text>
      )}
    </Group>
  )
}

function CommitCards({ commits }: { commits: GitHubCommit[] }): React.JSX.Element {
  return (
    <Accordion
      multiple
      variant="separated"
      chevron={<CaretDownIcon />}
      classNames={{
        item: '!bg-background-secondary !border-foreground-secondary/30',
        control: '!text-foreground hover:!bg-foreground-secondary/10',
        label: 'min-w-0 !overflow-hidden',
        chevron: '!text-foreground'
      }}
    >
      {commits.map((commit) => (
        <Accordion.Item key={commit.hash} value={commit.hash}>
          <Accordion.Control>
            <CommitHeader commit={commit} />
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap="xs">
              {commit.files.map((file) => (
                <CommitFile key={file.path} file={file} />
              ))}
              {!commit.files.length && <Text size="sm">No file changes</Text>}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  )
}

export function GitHubPublicationSummary({
  preview
}: {
  preview: GitHubPreview
}): React.JSX.Element {
  const { binding, branch, headCommit } = preview.approval
  return (
    <Stack gap="xs">
      <SummaryDetail icon={<BookBookmarkIcon size={18} />}>
        {binding.owner}/{binding.repository}
      </SummaryDetail>
      <SummaryDetail icon={<GitBranchIcon size={18} />}>{branch}</SummaryDetail>
      <SummaryDetail icon={<GitCommitIcon size={18} />}>
        <span title={headCommit}>{headCommit.slice(0, 7)}</span>
      </SummaryDetail>
      <Text size="sm" fw={600}>
        Commits since this Work Item’s base
      </Text>
      {preview.commits.length ? (
        <CommitCards commits={preview.commits} />
      ) : (
        <Text size="sm">No new commits</Text>
      )}
    </Stack>
  )
}
