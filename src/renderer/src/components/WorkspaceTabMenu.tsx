import { Menu } from '@mantine/core'
import type { SplitSide, WorkspaceTab } from '../models/workspaceTabs'
import type { WorkspaceTabs } from './useWorkspaceTabs'
import type { TabCloseScope } from '../models/workspaceActions'

export function WorkspaceMenuItem({
  children,
  onClick,
  disabled
}: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <Menu.Item
      className="!text-foreground hover:!bg-background"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Menu.Item>
  )
}

export function WorkspaceSplitActions({
  tabId,
  groupId,
  tabs,
  lowercaseLabels = false
}: {
  tabId: string | null
  groupId: string
  tabs: WorkspaceTabs
  lowercaseLabels?: boolean
}): React.JSX.Element {
  const actions: { side: SplitSide; label: string }[] = [
    { side: 'left', label: 'Left' },
    { side: 'right', label: 'Right' },
    { side: 'top', label: 'Above' },
    { side: 'bottom', label: 'Below' }
  ]
  return (
    <>
      {actions.map(({ side, label }) => (
        <WorkspaceMenuItem
          key={side}
          disabled={!tabId}
          onClick={() => tabId && tabs.drop({ tabId }, groupId, undefined, side, true)}
        >
          Split {lowercaseLabels ? label.toLowerCase() : label}
        </WorkspaceMenuItem>
      ))}
    </>
  )
}

function CloseActions({
  tab,
  tabs
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
}): React.JSX.Element {
  const actions: { scope: TabCloseScope; label: string }[] = [
    { scope: 'tab', label: 'Close' },
    { scope: 'others', label: 'Close Others' },
    { scope: 'right', label: 'Close to the Right' },
    { scope: 'group', label: 'Close Group Tabs' },
    { scope: 'all', label: 'Close All' }
  ]
  return (
    <>
      {actions.map(({ scope, label }) => (
        <WorkspaceMenuItem key={scope} onClick={() => tabs.close(tab.id, scope)}>
          {label}
        </WorkspaceMenuItem>
      ))}
      <WorkspaceMenuItem disabled={!tabs.session.closedTabs?.length} onClick={tabs.reopen}>
        Reopen Closed Tab
      </WorkspaceMenuItem>
    </>
  )
}

function TabViewActions({
  tab,
  tabs
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
}): React.JSX.Element {
  return (
    <>
      <WorkspaceSplitActions tabId={tab.id} groupId={tab.groupId} tabs={tabs} />
      <WorkspaceMenuItem onClick={() => tabs.splitInside(tab.id)}>
        {tab.innerView ? 'Join Editor in Group' : 'Split Editor in Group'}
      </WorkspaceMenuItem>
      {tab.innerView && (
        <WorkspaceMenuItem
          onClick={() =>
            tabs.splitInside(
              tab.id,
              tab.innerView?.direction === 'horizontal' ? 'vertical' : 'horizontal'
            )
          }
        >
          Toggle Split Orientation
        </WorkspaceMenuItem>
      )}
      <WorkspaceMenuItem onClick={() => tabs.maximize(tab.groupId)}>
        {tabs.session.maximizedGroupId === tab.groupId ? 'Restore Group Sizes' : 'Maximize Group'}
      </WorkspaceMenuItem>
    </>
  )
}

interface WorkspaceTabMenuProps {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  children: React.ReactNode
  opened: boolean
  onChange: (opened: boolean) => void
}

export default function WorkspaceTabMenu({
  tab,
  tabs,
  children,
  opened,
  onChange
}: WorkspaceTabMenuProps): React.JSX.Element {
  return (
    <Menu
      opened={opened}
      onChange={(next) => {
        if (!next) onChange(false)
      }}
      trigger="click"
      transitionProps={{ duration: 0 }}
      withinPortal
      position="bottom-start"
    >
      <Menu.Target>{children}</Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        <WorkspaceMenuItem onClick={() => tabs.pin(tab.id)}>
          {tab.pinned ? 'Unpin Tab' : 'Pin Tab'}
        </WorkspaceMenuItem>
        <WorkspaceMenuItem onClick={() => tabs.promote(tab.id)}>Keep Open</WorkspaceMenuItem>
        <Menu.Divider className="!border-foreground-secondary/20" />
        <TabViewActions tab={tab} tabs={tabs} />
        <Menu.Divider className="!border-foreground-secondary/20" />
        <WorkspaceMenuItem onClick={() => tabs.detach([tab.id])}>
          Move into New Window
        </WorkspaceMenuItem>
        <WorkspaceMenuItem onClick={() => tabs.detach([tab.id], true)}>
          Copy into New Window
        </WorkspaceMenuItem>
        <CloseActions tab={tab} tabs={tabs} />
      </Menu.Dropdown>
    </Menu>
  )
}
