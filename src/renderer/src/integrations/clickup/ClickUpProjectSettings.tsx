import { Accordion, Anchor, Checkbox, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { ListSyncFields, type ProjectBindingProps } from '../taskSources/ListSyncFields'
import { ClickUpProjectLists } from './ClickUpProjectLists'
import { ClickUpTaskImport } from './ClickUpTaskImport'
import { TaskSourceContext } from '../taskSources/taskSourceContext'
import { useTaskSourceControls } from '../taskSources/useTaskSourceControls'
import { UpdatePermission } from './UpdatePermission'
import { ProjectPublication } from '../taskSources/ProjectPublication'

function CommentPermission({
  checked,
  onChange,
  disabled
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <Checkbox
      classNames={{
        input: '!bg-background !border-foreground-secondary',
        label: '!text-foreground',
        icon: '!text-foreground',
        description: '!text-foreground-secondary'
      }}
      label="Post PR links as ClickUp comments (fallback)"
      description="Applies to all Lists in this Project; task assignees and watchers may be notified. Leave off for native linking."
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  )
}

function SyncOptions(props: ProjectBindingProps): React.JSX.Element {
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  const [fallback, setFallback] = useState(saved?.commentFallback ?? false)
  const lists = saved?.lists ?? []
  return (
    <Stack gap="sm">
      <Text size="sm" className="!text-foreground-secondary">
        Import works without these options. Saved mappings authorize status updates during explicit
        refreshes.
      </Text>
      <UpdatePermission {...props} />
      {lists.map((list) => (
        <Stack
          key={JSON.stringify(list)}
          role="group"
          aria-label={`${list.name} automatic status updates`}
          gap="sm"
          className="rounded-md border border-foreground-secondary/20 p-3"
        >
          <Text fw={600}>{list.name}</Text>
          <ListSyncFields {...props} list={list} commentFallback={fallback}>
            <CommentPermission checked={fallback} disabled={props.busy} onChange={setFallback} />
          </ListSyncFields>
        </Stack>
      ))}
    </Stack>
  )
}

function NativePRHelp(): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Anchor
        size="sm"
        className="!text-foreground underline"
        href="https://help.clickup.com/hc/en-us/articles/6305771568791-GitHub-integration"
        target="_blank"
        rel="noreferrer"
      >
        Set up ClickUp’s native GitHub integration
      </Anchor>
      <Text size="sm">
        Map this repository to the task’s Space in ClickUp. Cubit adds the task reference to new PR
        previews. For an existing PR, use Add GitHub link in the ClickUp task’s GitHub panel. Cubit
        cannot verify native association.
      </Text>
    </Stack>
  )
}

function ConnectedOptions(props: ProjectBindingProps): React.JSX.Element {
  return (
    <Accordion
      classNames={{
        item: '!border-foreground-secondary/20',
        control: '!text-foreground hover:!bg-background-secondary',
        content: '!text-foreground',
        chevron: '!text-foreground-secondary'
      }}
    >
      <Accordion.Item value="sync">
        <Accordion.Control>Status mappings</Accordion.Control>
        <Accordion.Panel>
          <SyncOptions {...props} />
        </Accordion.Panel>
      </Accordion.Item>
      <Accordion.Item value="github">
        <Accordion.Control>Native GitHub PR linking</Accordion.Control>
        <Accordion.Panel>
          <NativePRHelp />
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  )
}

function BindingForm(props: ProjectBindingProps): React.JSX.Element {
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  return (
    <Stack gap="md">
      <Text size="sm" className="!text-foreground-secondary">
        Syncing tasks assigned to {props.snapshot.account?.name}.
      </Text>
      <ClickUpProjectLists {...props} />
      {saved && <ConnectedOptions {...props} />}
      {saved && (
        <TaskSourceContext.Provider value="clickup">
          <ProjectPublication projectId={props.projectId} ImportAction={ClickUpTaskImport} />
        </TaskSourceContext.Provider>
      )}
    </Stack>
  )
}

export function ClickUpProjectSettings({ projectId }: { projectId: string }): React.JSX.Element {
  const { snapshot, busy, error, run } = useTaskSourceControls('clickup')
  return (
    <Stack component="section" aria-label="Project task source" gap="sm">
      {snapshot?.account ? (
        <BindingForm
          key={`${projectId}:${snapshot.account.id}`}
          {...{ projectId, snapshot, run, busy }}
        />
      ) : (
        <Text size="sm">
          Connect your ClickUp account under Settings → Integrations, then return here to choose a
          List for this Project.
        </Text>
      )}
      {error && <Text role="alert">{error}</Text>}
      {snapshot?.refreshError && <Text role="alert">{snapshot.refreshError}</Text>}
    </Stack>
  )
}
