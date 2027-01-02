import { getCommandDefinition } from './workbenchCommandDefinitions'
import { isFloatingWindow } from './useWorkbenchSession'
import { Menu } from '@mantine/core'
import type { SplitSide, WorkbenchTab } from '../../models/workbenchTabs'
import type { WorkbenchTabs } from './useWorkbenchTabs'
import type { TabCloseScope } from './workbenchActions'

export function WorkbenchMenuItem({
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

export function WorkbenchSplitActions({
  tabId,
  groupId,
  tabs,
  lowercaseLabels = false
}: {
  tabId: string | null
  groupId: string
  tabs: WorkbenchTabs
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
        <WorkbenchMenuItem
          key={side}
          disabled={!tabId || tabs.transferring.has(tabId)}
          onClick={() => tabId && tabs.drop({ tabId }, { groupId, side, copy: true })}
        >
          Split {lowercaseLabels ? label.toLowerCase() : label}
        </WorkbenchMenuItem>
      ))}
    </>
  )
}

export function CloseActions({
  tab,
  tabs,
  supporting,
  transferring
}: {
  tab: WorkbenchTab
  tabs: Pick<WorkbenchTabs, 'session' | 'close' | 'reopen'>
  supporting?: boolean
  transferring?: boolean
}): React.JSX.Element {
  const actions: { scope: TabCloseScope; label: string }[] = [
    { scope: 'tab', label: 'Close' },
    { scope: 'others', label: supporting ? 'Close other tabs' : 'Close Others' },
    { scope: 'right', label: supporting ? 'Close tabs to the right' : 'Close to the Right' },
    { scope: 'group', label: 'Close Group Tabs' },
    { scope: 'all', label: supporting ? 'Close all tabs' : 'Close All' }
  ]
  return (
    <>
      {actions
        .filter(({ scope }) => !supporting || scope !== 'group')
        .map(({ scope, label }) => (
          <WorkbenchMenuItem
            key={scope}
            disabled={scope === 'tab' && transferring}
            onClick={() => tabs.close(tab.id, scope)}
          >
            {label}
          </WorkbenchMenuItem>
        ))}
      <WorkbenchMenuItem disabled={!tabs.session.closedTabs?.length} onClick={tabs.reopen}>
        Reopen Closed Tab
      </WorkbenchMenuItem>
    </>
  )
}

function TabViewActions({
  tab,
  tabs
}: {
  tab: WorkbenchTab
  tabs: WorkbenchTabs
}): React.JSX.Element {
  const transferring = tabs.transferring.has(tab.id)
  return (
    <>
      <WorkbenchSplitActions tabId={tab.id} groupId={tab.groupId} tabs={tabs} />
      <WorkbenchMenuItem disabled={transferring} onClick={() => tabs.splitInside(tab.id)}>
        {tab.innerView ? 'Join Editor in Group' : 'Split Editor in Group'}
      </WorkbenchMenuItem>
      {tab.innerView && (
        <WorkbenchMenuItem
          disabled={transferring}
          onClick={() =>
            tabs.splitInside(
              tab.id,
              tab.innerView?.direction === 'horizontal' ? 'vertical' : 'horizontal'
            )
          }
        >
          Toggle Split Orientation
        </WorkbenchMenuItem>
      )}
      <WorkbenchMenuItem onClick={() => tabs.maximize(tab.groupId)}>
        {tabs.session.maximizedGroupId === tab.groupId ? 'Restore Group Sizes' : 'Maximize Group'}
      </WorkbenchMenuItem>
    </>
  )
}

function TabWindowActions({
  tab,
  tabs
}: {
  tab: WorkbenchTab
  tabs: WorkbenchTabs
}): React.JSX.Element {
  const transferring = tabs.transferring.has(tab.id)
  const ids = tabs.session.selectedIds?.includes(tab.id) ? tabs.session.selectedIds : [tab.id]
  return (
    <>
      {isFloatingWindow() && (
        <WorkbenchMenuItem
          disabled={ids.some((id) => tabs.transferring.has(id))}
          onClick={() => tabs.returnToMain(ids)}
        >
          {getCommandDefinition('file.returnMain').label}
        </WorkbenchMenuItem>
      )}
      <WorkbenchMenuItem disabled={transferring} onClick={() => tabs.detach([tab.id])}>
        Move into New Window
      </WorkbenchMenuItem>
      <WorkbenchMenuItem disabled={transferring} onClick={() => tabs.detach([tab.id], true)}>
        Copy into New Window
      </WorkbenchMenuItem>
    </>
  )
}

interface WorkbenchTabMenuProps {
  tab: WorkbenchTab
  tabs: Pick<WorkbenchTabs, 'session' | 'close' | 'reopen' | 'pin' | 'promote'>
  workspace?: WorkbenchTabs
  children: React.ReactNode
  opened: boolean
  onChange: (opened: boolean) => void
}

export function WorkbenchTabMenu({
  tab,
  tabs,
  workspace,
  children,
  opened,
  onChange
}: WorkbenchTabMenuProps): React.JSX.Element {
  const transferring = workspace?.transferring.has(tab.id)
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
        <WorkbenchMenuItem onClick={() => tabs.pin(tab.id)}>
          {tab.pinned ? 'Unpin Tab' : 'Pin Tab'}
        </WorkbenchMenuItem>
        {workspace && (
          <WorkbenchMenuItem onClick={() => tabs.promote(tab.id)}>Keep Open</WorkbenchMenuItem>
        )}
        {workspace && (
          <>
            <Menu.Divider className="!border-foreground-secondary/20" />
            <TabViewActions tab={tab} tabs={workspace} />
            <Menu.Divider className="!border-foreground-secondary/20" />
          </>
        )}
        {workspace && <TabWindowActions tab={tab} tabs={workspace} />}
        <CloseActions tab={tab} tabs={tabs} supporting={!workspace} transferring={transferring} />
      </Menu.Dropdown>
    </Menu>
  )
}
