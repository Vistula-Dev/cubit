import { Accordion, Anchor, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { ClickUpListSyncCard } from './ClickUpListSyncCard'
import { ClickUpProjectLists, type ClickUpProjectBindingProps } from './ClickUpProjectLists'
import { useClickUp } from './useClickUp'

function SyncOptions(props: ClickUpProjectBindingProps): React.JSX.Element {
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  const [fallback, setFallback] = useState(saved?.commentFallback ?? false)
  const lists = saved?.lists ?? []
  return (
    <Stack gap="sm">
      <Text size="sm" className="!text-foreground-secondary">
        Task import works without these options. Choose mappings only if you want Cubit to update
        ClickUp statuses automatically.
      </Text>
      {lists.map((list) => (
        <ClickUpListSyncCard
          key={JSON.stringify(list)}
          {...props}
          list={list}
          commentFallback={fallback}
          onCommentFallbackChange={setFallback}
        />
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

function ConnectedOptions(props: ClickUpProjectBindingProps): React.JSX.Element {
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
        <Accordion.Control>Automatic status updates</Accordion.Control>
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

function BindingForm(props: ClickUpProjectBindingProps): React.JSX.Element {
  const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
  return (
    <Stack gap="md">
      <Text size="sm" className="!text-foreground-secondary">
        Syncing tasks assigned to {props.snapshot.account?.name}.
      </Text>
      <ClickUpProjectLists {...props} />
      {saved && <ConnectedOptions {...props} />}
    </Stack>
  )
}

export function ClickUpProjectSettings({ projectId }: { projectId: string }): React.JSX.Element {
  const { snapshot, busy, error, run } = useClickUp()
  return (
    <Stack component="section" aria-label="Project task source" gap="sm">
      <Text fw={600}>ClickUp task sync</Text>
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
      {snapshot?.error && <Text role="alert">{snapshot.error}</Text>}
    </Stack>
  )
}
