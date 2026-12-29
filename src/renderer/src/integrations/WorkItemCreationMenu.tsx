import { Button, Menu, Tooltip } from '@mantine/core'
import { CaretDownIcon, DownloadSimpleIcon, GithubLogoIcon, PlusIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { TaskSourceContext } from './taskSources/taskSourceContext'
import { ClickUpImportModal } from './clickup/ClickUpTaskImport'
import { buttonClass } from '../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../shared/integrations/taskSources/contracts'
import { useTaskSourceControls, type TaskSourceControls } from './taskSources/useTaskSourceControls'
import { IssueBrowserModal } from './github/IssueBrowser'

type ImportSource = 'clickup' | 'github'
interface CreationAction {
  label: string
  icon: typeof PlusIcon
  onClick: () => void
}

function canImport(snapshot: TaskSourceSnapshot | null, projectId: string): boolean {
  const binding = snapshot?.projects.find(({ id }) => id === projectId)?.binding
  return Boolean(
    snapshot?.account && binding?.accountId === snapshot.account.id && binding.lists.length
  )
}

function CreationDropdown({ actions }: { actions: CreationAction[] }): React.JSX.Element {
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <Tooltip
          label="Work Item options"
          classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
        >
          <Button
            aria-label="Work Item options"
            className={`${buttonClass} !border-l !border-background/30`}
            px="xs"
          >
            <CaretDownIcon aria-hidden size={16} />
          </Button>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary !border-foreground-secondary/20">
        {actions.map(({ label, icon: Icon, onClick }) => (
          <Menu.Item
            key={label}
            className="!text-foreground hover:!bg-foreground-secondary/20"
            leftSection={<Icon aria-hidden size={16} />}
            onClick={onClick}
          >
            {label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

function WorkItemImportModals({
  projectId,
  source,
  clickup,
  onClose
}: {
  projectId: string
  source: ImportSource | null
  clickup: TaskSourceControls
  onClose: () => void
}): React.JSX.Element {
  return (
    <>
      <TaskSourceContext.Provider value="clickup">
        <ClickUpImportModal
          projectId={projectId}
          controls={clickup}
          opened={source === 'clickup'}
          onClose={onClose}
        />
      </TaskSourceContext.Provider>
      <TaskSourceContext.Provider value="github">
        <IssueBrowserModal projectId={projectId} opened={source === 'github'} onClose={onClose} />
      </TaskSourceContext.Provider>
    </>
  )
}

export function WorkItemCreationMenu({
  projectId,
  onCreate
}: {
  projectId: string
  onCreate: () => void
}): React.JSX.Element {
  const clickup = useTaskSourceControls('clickup')
  const github = useTaskSourceControls('github')
  const [source, setSource] = useState<ImportSource | null>(null)
  const actions: CreationAction[] = [
    { label: 'New Work Item', icon: PlusIcon, onClick: onCreate },
    ...(canImport(clickup.snapshot, projectId)
      ? [{ label: 'From ClickUp', icon: DownloadSimpleIcon, onClick: () => setSource('clickup') }]
      : []),
    ...(canImport(github.snapshot, projectId)
      ? [{ label: 'From GitHub', icon: GithubLogoIcon, onClick: () => setSource('github') }]
      : [])
  ]
  return (
    <>
      <Button.Group>
        <Button className={buttonClass} leftSection={<PlusIcon aria-hidden />} onClick={onCreate}>
          New Work Item
        </Button>
        <CreationDropdown actions={actions} />
      </Button.Group>
      <WorkItemImportModals
        projectId={projectId}
        source={source}
        clickup={clickup}
        onClose={() => setSource(null)}
      />
    </>
  )
}
