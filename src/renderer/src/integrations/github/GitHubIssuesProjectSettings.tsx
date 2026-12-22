import { Button, Checkbox, Group, MultiSelect, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { TaskSourceBinding } from '../../../../shared/integrations/taskSources/externalTask'
import type { IssueRemote } from '../../../../shared/integrations/github/issues'
import { TaskSourceContext } from '../taskSources/taskSourceContext'
import { CollapsibleCard } from '../../components/CollapsibleCard'
import { ListSyncFields } from '../taskSources/ListSyncFields'
import { ProjectPublication } from '../taskSources/ProjectPublication'
import { buttonClass, inputClasses } from '../../components/controlClasses'
import {
  useTaskSourceControls,
  type TaskSourceControls
} from '../taskSources/useTaskSourceControls'
import { FieldAction, FieldHeader } from '../../components/FieldHeader'
import { IssueBrowser } from './IssueBrowser'

interface RepositoryControls {
  selected: string[]
  setSelected: (value: string[]) => void
  busy: boolean
  error: string
  options: { value: string; label: string }[]
  load: () => Promise<void>
  save: (reviewed: boolean) => Promise<void>
  affected: string[]
}

function useRepositorySelection({
  projectId,
  controls
}: {
  projectId: string
  controls: TaskSourceControls
}): RepositoryControls {
  const saved = controls.snapshot?.projects.find(({ id }) => id === projectId)?.binding
  const [remotes, setRemotes] = useState<IssueRemote[]>([])
  const [selected, setSelected] = useState(saved?.lists.map(({ id }) => id) ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const reply = await window.api.integrations.githubIssues.request({
        action: 'remotes',
        projectId
      })
      if (reply.ok) setRemotes(reply.remotes)
      else setError(reply.error)
    } catch {
      setError('Could not load GitHub remotes. Check GitHub CLI sign-in and repository access.')
    } finally {
      setBusy(false)
    }
  }
  const save = async (reviewed: boolean): Promise<void> => {
    if (!controls.snapshot?.account) return
    const reply = selected.length ? await controls.run({ action: 'lists', ids: selected }) : null
    if (reply && !reply.ok) return
    const lists = reply?.lists ?? []
    const binding: TaskSourceBinding | null = lists.length
      ? {
          vendor: 'github',
          accountId: controls.snapshot.account.id,
          commentFallback: false,
          lists: lists.map((list) => ({
            ...list,
            mappings: saved?.lists.find(({ id }) => id === list.id)?.mappings ?? {}
          }))
        }
      : null
    await controls.run({ action: 'bind', projectId, binding, reviewedLinkedChanges: reviewed })
  }
  const options = [
    ...new Map(
      [
        ...(saved?.lists.map((list) => ({ id: list.id, name: list.name, remote: 'connected' })) ??
          []),
        ...remotes
      ].map((remote) => [
        remote.id,
        { value: remote.id, label: `${remote.name} (${remote.remote})` }
      ])
    ).values()
  ]
  const affected =
    controls.snapshot?.items
      .filter(
        (item) =>
          item.projectId === projectId &&
          (item.task.accountId !== controls.snapshot?.account?.id ||
            !selected.includes(item.task.listId))
      )
      .map(({ name }) => name) ?? []
  return {
    selected,
    setSelected,
    busy: busy || controls.busy,
    error,
    options,
    load,
    save,
    affected
  }
}

function RepositorySave({
  busy,
  affected,
  onSave
}: {
  busy: boolean
  affected: string[]
  onSave: (reviewed: boolean) => Promise<void>
}): React.JSX.Element {
  const [reviewed, setReviewed] = useState(false)
  return (
    <Stack gap="xs">
      {affected.length > 0 && (
        <>
          <Text size="sm">Affected Work Items: {affected.join(', ')}</Text>
          <Checkbox
            label="I reviewed the linked Work Items affected by this change."
            checked={reviewed}
            onChange={(event) => setReviewed(event.currentTarget.checked)}
            classNames={{
              input: 'checked:!bg-foreground checked:!border-foreground',
              icon: '!text-background',
              label: '!text-foreground'
            }}
          />
        </>
      )}
      <Button
        className={buttonClass}
        disabled={busy || (affected.length > 0 && !reviewed)}
        onClick={() => void onSave(reviewed)}
      >
        Save Issue repositories
      </Button>
    </Stack>
  )
}

function RepositorySelection({
  projectId,
  controls
}: {
  projectId: string
  controls: TaskSourceControls
}): React.JSX.Element {
  const { selected, setSelected, busy, error, options, load, save, affected } =
    useRepositorySelection({
      projectId,
      controls
    })
  return (
    <Stack component="section" aria-label="Repositories" gap="sm">
      <Group justify="space-between" wrap="nowrap">
        <FieldHeader
          label="Repositories"
          description="Removing a repository preserves linked Work Items and history. Reconnect the original repository to continue linked work."
        />
        <FieldAction
          label="Load repository remotes"
          disabled={busy || controls.busy}
          onClick={() => void load()}
        >
          <ArrowClockwiseIcon size={16} aria-hidden />
        </FieldAction>
      </Group>
      <MultiSelect
        label="Issue repositories"
        classNames={inputClasses}
        data={options}
        value={selected}
        onChange={setSelected}
        disabled={busy || controls.busy}
      />
      <RepositorySave
        key={JSON.stringify(affected)}
        busy={busy || !controls.snapshot?.account}
        affected={affected}
        onSave={save}
      />
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}

function IssueProgressLabels({
  projectId,
  controls
}: {
  projectId: string
  controls: TaskSourceControls
}): React.JSX.Element {
  const snapshot = controls.snapshot
  const binding = snapshot?.projects.find(({ id }) => id === projectId)?.binding
  return (
    <Stack component="section" aria-label="Progress labels" gap="sm">
      <FieldHeader
        label="Progress labels"
        description="Optional progress labels: saving mappings authorizes label updates when Cubit's stage changes and during manual refreshes. Other labels are preserved. Issue state does not follow Cubit's stage."
      />
      {snapshot && binding ? (
        binding.lists.map((list) => (
          <CollapsibleCard key={JSON.stringify(list)} title={list.name}>
            <ListSyncFields
              projectId={projectId}
              snapshot={snapshot}
              busy={controls.busy}
              run={controls.run}
              list={list}
            />
          </CollapsibleCard>
        ))
      ) : (
        <Text size="sm" className="!text-foreground-secondary">
          Connect an Issue repository to configure progress labels.
        </Text>
      )}
    </Stack>
  )
}

function IssueImport({ projectId }: { projectId: string }): React.JSX.Element {
  return (
    <Stack component="section" aria-label="Import Issue" gap="sm">
      <FieldHeader label="Import Issue" />
      <IssueBrowser projectId={projectId} />
    </Stack>
  )
}

function IssueExport({ projectId }: { projectId: string }): React.JSX.Element {
  return (
    <Stack component="section" aria-label="Export Work Items as Issues" gap="sm">
      <FieldHeader label="Export Work Items as Issues" />
      <ProjectPublication projectId={projectId} />
    </Stack>
  )
}

function IssueSettings({ projectId }: { projectId: string }): React.JSX.Element {
  const controls = useTaskSourceControls()
  const snapshot = controls.snapshot
  const binding = snapshot?.projects.find(({ id }) => id === projectId)?.binding
  return (
    <Stack component="section" aria-label="GitHub Issues settings" gap="lg">
      <Text size="sm" className="!text-foreground-secondary">
        Uses the shared GitHub CLI account. Issue repositories are independent of the PR repository.
      </Text>
      <RepositorySelection
        key={`${projectId}:${JSON.stringify(binding)}`}
        projectId={projectId}
        controls={controls}
      />
      <IssueProgressLabels projectId={projectId} controls={controls} />
      <IssueImport projectId={projectId} />
      <IssueExport projectId={projectId} />
      {(controls.error || snapshot?.refreshError) && (
        <Text role="alert">{controls.error || snapshot?.refreshError}</Text>
      )}
    </Stack>
  )
}

export function GitHubIssuesProjectSettings({
  projectId
}: {
  projectId: string
}): React.JSX.Element {
  return (
    <TaskSourceContext.Provider value="github">
      <IssueSettings projectId={projectId} />
    </TaskSourceContext.Provider>
  )
}
