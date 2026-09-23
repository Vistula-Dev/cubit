import { Alert, Button, Select, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { WorkItem } from '@renderer/models/WorkItem'
import type { ProjectReply } from '../../../shared/projects'

interface WorkItemWorkspaceControlProps {
  onCreated: () => Promise<void>
  workItem: Pick<WorkItem, 'id' | 'workspace' | 'promotion'>
}

type WorkspaceOptions = Extract<ProjectReply, { ok: true }>['workspaceOptions']

interface WorkspaceCreationState {
  options: WorkspaceOptions
  baseCommit: string | null
  error: string | null
  creating: boolean
  setBaseCommit: (value: string | null) => void
  create: () => Promise<void>
}

function useWorkspaceCreation({
  onCreated,
  workItem
}: WorkItemWorkspaceControlProps): WorkspaceCreationState {
  const [options, setOptions] = useState<WorkspaceOptions>()
  const [baseCommit, setBaseCommit] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    let current = true
    void window.api.projects
      .request({ action: 'workspaceOptions', workItemId: workItem.id })
      .then((reply) => {
        if (!current) return
        if (reply.ok) setOptions(reply.workspaceOptions)
        else setError(reply.error)
      })
      .catch(() => current && setError('Could not inspect the Project repository.'))
    return () => {
      current = false
    }
  }, [workItem.id])

  const create = async (): Promise<void> => {
    if (!baseCommit) return
    setCreating(true)
    setError(null)
    try {
      const reply = await window.api.projects.request({
        action: 'createWorkspace',
        workItemId: workItem.id,
        baseCommit
      })
      if (!reply.ok) setError(reply.error)
      else await onCreated()
    } catch {
      setError('Could not create the Work Item Workspace.')
    } finally {
      setCreating(false)
    }
  }
  return { options, baseCommit, error, creating, setBaseCommit, create }
}

function WorkspaceExplanation({
  options,
  promotion
}: {
  options: WorkspaceOptions
  promotion: WorkItem['promotion']
}): React.JSX.Element {
  return (
    <>
      {options && !options.bases.length && (
        <Text size="sm">This repository has no commits to use as a base.</Text>
      )}
      {options?.dirtyFiles.length ? (
        <Alert
          className="!bg-background-secondary !text-foreground"
          title="Uncommitted changes excluded"
        >
          <Text size="sm">
            The canonical checkout has changes. They will not appear in this Workspace, and the
            checkout will not be changed.
          </Text>
          <Text component="pre" size="xs" style={{ whiteSpace: 'pre-wrap' }}>
            {options.dirtyFiles.join('\n')}
          </Text>
        </Alert>
      ) : null}
      {promotion && (
        <Stack gap="xs">
          <Text size="sm">Recorded promotion summary</Text>
          <Text size="sm">Design: {promotion.planningResult.content}</Text>
          <Text size="sm">
            Dirty files at promotion:{' '}
            {promotion.dirtyFiles.length ? promotion.dirtyFiles.join(', ') : 'none'}
          </Text>
        </Stack>
      )}
    </>
  )
}

function WorkspaceCreationForm(props: WorkItemWorkspaceControlProps): React.JSX.Element {
  const { workItem } = props
  const { options, baseCommit, error, creating, setBaseCommit, create } =
    useWorkspaceCreation(props)
  return (
    <>
      <Select
        data={(options?.bases ?? []).map(({ commit, subject }) => ({
          value: commit,
          label: `${commit.slice(0, 12)} ${subject}`
        }))}
        label="Committed base"
        onChange={setBaseCommit}
        placeholder="Choose a commit"
        searchable
        value={baseCommit}
      />
      <WorkspaceExplanation options={options} promotion={workItem.promotion} />
      {error && <Text role="alert">{error}</Text>}
      <Button disabled={!baseCommit || creating} onClick={() => void create()} type="button">
        Create Work Item Workspace
      </Button>
    </>
  )
}

export function WorkItemWorkspaceControl(props: WorkItemWorkspaceControlProps): React.JSX.Element {
  const { workItem } = props
  const [sourceAvailable, setSourceAvailable] = useState<boolean | null>(null)
  useEffect(() => {
    const sourceId = workItem.promotion?.sourceConversationId
    if (!sourceId) return
    let current = true
    void window.api.conversations
      .request({ action: 'read', conversationId: sourceId })
      .then((reply) => {
        if (current && reply.ok) setSourceAvailable(Boolean(reply.conversation))
      })
    return () => {
      current = false
    }
  }, [workItem.promotion?.sourceConversationId])
  return (
    <Stack gap="xs">
      <Text fw={600}>Work Item Workspace</Text>
      {workItem.promotion && sourceAvailable !== null && (
        <Text size="sm">
          Source Conversation:{' '}
          {sourceAvailable ? workItem.promotion.sourceConversationId : 'unavailable'}
        </Text>
      )}
      {workItem.workspace ? (
        <Text size="sm">
          Created from {workItem.workspace.baseCommit.slice(0, 12)} on {workItem.workspace.branch}.
        </Text>
      ) : (
        <WorkspaceCreationForm {...props} />
      )}
    </Stack>
  )
}
