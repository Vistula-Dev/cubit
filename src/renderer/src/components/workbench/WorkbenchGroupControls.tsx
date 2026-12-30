import { ActionIcon, Menu } from '@mantine/core'
import { DotsThreeIcon } from '@phosphor-icons/react'
import { workbenchGroups, type SplitSide, type WorkbenchGroup } from '../../models/workbenchTabs'
import type { WorkbenchPreset } from './workbenchActions'
import type { WorkbenchTabs } from './useWorkbenchTabs'
import { WorkbenchMenuItem as ArrangeItem, WorkbenchSplitActions } from './WorkbenchTabMenu'

function TabOrderActions({
  siblings,
  activeId,
  transferring,
  move
}: {
  siblings: { id: string }[]
  activeId: string | null
  transferring: boolean
  move: (beforeId?: string) => void
}): React.JSX.Element {
  const index = siblings.findIndex(({ id }) => id === activeId)
  return (
    <>
      <ArrangeItem
        disabled={transferring || index <= 0}
        onClick={() => move(siblings[index - 1]?.id)}
      >
        Move tab left
      </ArrangeItem>
      <ArrangeItem
        disabled={transferring || index < 0 || index === siblings.length - 1}
        onClick={() => move(siblings[index + 2]?.id)}
      >
        Move tab right
      </ArrangeItem>
    </>
  )
}

function GroupLayoutActions({
  group,
  tabs
}: {
  group: WorkbenchGroup
  tabs: WorkbenchTabs
}): React.JSX.Element {
  return (
    <>
      <ArrangeItem onClick={() => tabs.lock(group.id)}>
        {group.locked ? 'Unlock Group' : 'Lock Group'}
      </ArrangeItem>
      <ArrangeItem onClick={() => tabs.maximize(group.id)}>
        {tabs.session.maximizedGroupId === group.id ? 'Restore Group Sizes' : 'Maximize Group'}
      </ArrangeItem>
      <Menu.Label className="!text-foreground-secondary">Editor Layout</Menu.Label>
      {(
        [
          { preset: 'single', label: 'Single Group' },
          { preset: 'columns', label: 'Two Columns' },
          { preset: 'rows', label: 'Two Rows' },
          { preset: 'threeColumns', label: 'Three Columns' },
          { preset: 'grid', label: 'Grid (2 × 2)' }
        ] satisfies { preset: WorkbenchPreset; label: string }[]
      ).map(({ preset, label }) => (
        <ArrangeItem key={preset} onClick={() => tabs.preset(preset)}>
          {label}
        </ArrangeItem>
      ))}
    </>
  )
}

function GroupWindowActions({
  ids,
  tabs
}: {
  ids: string[]
  tabs: WorkbenchTabs
}): React.JSX.Element {
  const disabled = !ids.length || ids.some((id) => tabs.transferring.has(id))
  return (
    <>
      <ArrangeItem disabled={disabled} onClick={() => tabs.detach(ids)}>
        Move Group into New Window
      </ArrangeItem>
      <ArrangeItem disabled={disabled} onClick={() => tabs.detach(ids, true)}>
        Copy Group into New Window
      </ArrangeItem>
    </>
  )
}

function ArrangeActions({
  group,
  tabs
}: {
  group: WorkbenchGroup
  tabs: WorkbenchTabs
}): React.JSX.Element {
  const siblings = tabs.session.tabs.filter(({ groupId }) => groupId === group.id)
  const groups = workbenchGroups(tabs.session.layout)
  const transferring = !!group.activeId && tabs.transferring.has(group.activeId)
  const move = (beforeId?: string, side?: SplitSide, groupId?: string): void => {
    if (group.activeId)
      tabs.drop({ tabId: group.activeId }, { groupId: groupId ?? group.id, beforeId, side })
  }
  return (
    <>
      <TabOrderActions
        siblings={siblings}
        activeId={group.activeId}
        transferring={transferring}
        move={move}
      />
      <Menu.Divider className="!border-foreground-secondary/20" />
      <GroupWindowActions ids={siblings.map(({ id }) => id)} tabs={tabs} />
      <WorkbenchSplitActions
        tabId={group.activeId}
        groupId={group.id}
        tabs={tabs}
        lowercaseLabels
      />
      {groups.map(
        (target, index) =>
          target.id !== group.id && (
            <ArrangeItem
              key={target.id}
              disabled={transferring}
              onClick={() => move(undefined, undefined, target.id)}
            >
              Move to group {index + 1}
            </ArrangeItem>
          )
      )}
      <Menu.Divider className="!border-foreground-secondary/20" />
      <GroupLayoutActions group={group} tabs={tabs} />
    </>
  )
}

export function WorkbenchGroupControls({
  group,
  tabs
}: {
  group: WorkbenchGroup
  tabs: WorkbenchTabs
}): React.JSX.Element {
  return (
    <Menu position="bottom-end" transitionProps={{ duration: 0 }} withinPortal>
      <Menu.Target>
        <ActionIcon
          aria-label="Arrange tabs"
          className="!bg-background-secondary !text-foreground hover:!bg-background"
          variant="subtle"
        >
          <DotsThreeIcon aria-hidden size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        <ArrangeActions group={group} tabs={tabs} />
      </Menu.Dropdown>
    </Menu>
  )
}
