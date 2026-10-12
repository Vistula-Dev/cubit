import { Menu } from '@mantine/core'
import type { WorkspaceTab } from '../models/workspaceTabs'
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

export default function WorkspaceTabMenu({
  tab,
  tabs,
  children,
  opened,
  onChange
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  children: React.ReactNode
  opened: boolean
  onChange: (opened: boolean) => void
}): React.JSX.Element {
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
        {(['left', 'right', 'top', 'bottom'] as const).map((side) => (
          <WorkspaceMenuItem
            key={side}
            onClick={() => tabs.drop({ tabId: tab.id }, tab.groupId, undefined, side, true)}
          >
            Split{' '}
            {side === 'top'
              ? 'Above'
              : side === 'bottom'
                ? 'Below'
                : side === 'left'
                  ? 'Left'
                  : 'Right'}
          </WorkspaceMenuItem>
        ))}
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
