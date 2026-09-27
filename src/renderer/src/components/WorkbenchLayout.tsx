import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import {
  ChatCircleTextIcon,
  SidebarSimpleIcon,
  SquaresFourIcon,
  TerminalWindowIcon,
  XIcon
} from '@phosphor-icons/react'
import { useState } from 'react'
import ProviderSettings from './ProviderSettings'

type WorkbenchView = 'conversations' | 'workspace'

interface WorkbenchLayoutProps {
  children: React.ReactNode
  context: string
  currentView: WorkbenchView
  onOpenConversations: () => void
  onOpenWorkspace: () => void
}

function NavigationButton({
  active,
  children,
  icon,
  onClick
}: {
  active: boolean
  children: React.ReactNode
  icon: React.ReactNode
  onClick: () => void
}): React.JSX.Element {
  return (
    <Button
      className={`justify-start ${
        active
          ? '!bg-background !text-foreground'
          : '!text-foreground-secondary hover:!bg-background'
      }`}
      fullWidth
      leftSection={icon}
      onClick={onClick}
      variant="subtle"
    >
      {children}
    </Button>
  )
}

function WorkbenchNavigation({
  context,
  currentView,
  onOpenConversations,
  onOpenWorkspace
}: Omit<WorkbenchLayoutProps, 'children'>): React.JSX.Element {
  return (
    <aside
      className="flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background-secondary p-3"
      style={{ gridRow: '1 / -1' }}
    >
      <Text fw={700} px="xs" py="sm">
        ai-agile
      </Text>
      <Stack gap="xs" mt="md">
        <NavigationButton
          active={currentView === 'workspace'}
          icon={<SquaresFourIcon aria-hidden size={18} />}
          onClick={onOpenWorkspace}
        >
          Workspace
        </NavigationButton>
        <NavigationButton
          active={currentView === 'conversations'}
          icon={<ChatCircleTextIcon aria-hidden size={18} />}
          onClick={onOpenConversations}
        >
          Chat
        </NavigationButton>
      </Stack>
      <Text c="dimmed" mt="xl" px="xs" size="xs" tt="uppercase">
        Context
      </Text>
      <button
        aria-label="Open current workspace context"
        className="mt-2 truncate rounded-sm bg-background px-3 py-2 text-left text-sm"
        onClick={onOpenWorkspace}
        type="button"
      >
        {context}
      </button>
      <div className="mt-auto">
        <ProviderSettings />
      </div>
    </aside>
  )
}

function SupportingPanel(): React.JSX.Element {
  return (
    <aside
      aria-label="Supporting panel"
      className="col-start-3 min-h-0 overflow-auto rounded-sm border border-foreground-secondary/20 bg-background-secondary p-4"
      style={{ gridRow: '1 / -1' }}
    >
      <Text fw={600}>Supporting panel</Text>
      <Text c="dimmed" mt="xs" size="sm">
        Select something in the workspace to see related details here.
      </Text>
    </aside>
  )
}

function TerminalPanel({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <section
      aria-label="Terminal panel"
      className="col-start-2 row-start-2 overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background-secondary"
    >
      <Group className="border-b border-foreground-secondary/20 px-4 py-2" justify="space-between">
        <Group gap="xs">
          <TerminalWindowIcon aria-hidden size={17} />
          <Text fw={600} size="sm">
            Terminal
          </Text>
        </Group>
        <ActionIcon
          aria-label="Hide terminal panel"
          className="!text-foreground-secondary hover:!bg-background"
          onClick={onClose}
          variant="subtle"
        >
          <XIcon aria-hidden size={16} />
        </ActionIcon>
      </Group>
      <Text c="dimmed" p="md" size="sm">
        No terminal session is open.
      </Text>
    </section>
  )
}

function PanelToggle({
  active,
  icon,
  label,
  onClick
}: {
  active: boolean
  icon: React.ReactNode
  label: string
  onClick: () => void
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        aria-pressed={active}
        className={
          active
            ? '!bg-background !text-foreground'
            : '!text-foreground-secondary hover:!bg-background'
        }
        onClick={onClick}
        variant="subtle"
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  )
}

function WorkbenchHeader({
  context,
  supportOpen,
  terminalOpen,
  onToggleSupport,
  onToggleTerminal
}: {
  context: string
  supportOpen: boolean
  terminalOpen: boolean
  onToggleSupport: () => void
  onToggleTerminal: () => void
}): React.JSX.Element {
  return (
    <header className="flex shrink-0 items-end justify-between border-b border-foreground-secondary/20 bg-background-secondary px-5 pt-3">
      <Stack gap={4}>
        <Text c="dimmed" size="xs">
          Workspace / {context}
        </Text>
        <Text className="border-b-2 border-foreground pb-2" fw={600} size="sm">
          Overview
        </Text>
      </Stack>
      <Group gap="xs" pb="sm">
        <PanelToggle
          active={supportOpen}
          icon={<SidebarSimpleIcon aria-hidden size={18} />}
          label={supportOpen ? 'Hide supporting panel' : 'Show supporting panel'}
          onClick={onToggleSupport}
        />
        <PanelToggle
          active={terminalOpen}
          icon={<TerminalWindowIcon aria-hidden size={18} />}
          label={terminalOpen ? 'Hide terminal panel' : 'Show terminal panel'}
          onClick={onToggleTerminal}
        />
      </Group>
    </header>
  )
}

export default function WorkbenchLayout({
  children,
  context,
  currentView,
  onOpenConversations,
  onOpenWorkspace
}: WorkbenchLayoutProps): React.JSX.Element {
  const [supportOpen, setSupportOpen] = useState(true)
  const [terminalOpen, setTerminalOpen] = useState(false)

  return (
    <div
      className="grid h-screen gap-1 overflow-hidden bg-background p-1"
      style={{
        gridTemplateColumns: `14rem minmax(0, 1fr)${supportOpen ? ' 18rem' : ''}`,
        gridTemplateRows: terminalOpen ? 'minmax(0, 1fr) 12rem' : 'minmax(0, 1fr)'
      }}
    >
      <WorkbenchNavigation
        context={context}
        currentView={currentView}
        onOpenConversations={onOpenConversations}
        onOpenWorkspace={onOpenWorkspace}
      />
      <section className="col-start-2 row-start-1 flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background">
        <WorkbenchHeader
          context={context}
          onToggleSupport={() => setSupportOpen((current) => !current)}
          onToggleTerminal={() => setTerminalOpen((current) => !current)}
          supportOpen={supportOpen}
          terminalOpen={terminalOpen}
        />
        <section className="min-h-0 flex-1 overflow-auto p-6">{children}</section>
      </section>
      {supportOpen && <SupportingPanel />}
      {terminalOpen && <TerminalPanel onClose={() => setTerminalOpen(false)} />}
    </div>
  )
}
