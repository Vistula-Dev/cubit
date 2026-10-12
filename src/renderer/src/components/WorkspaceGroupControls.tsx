import { ActionIcon, Menu } from '@mantine/core'
import { DotsThreeIcon } from '@phosphor-icons/react'
import { workspaceGroups, type SplitSide, type WorkspaceGroup } from '../models/workspaceTabs'
import type { WorkspaceTabs } from './useWorkspaceTabs'

const splitActions: { side: SplitSide; label: string }[] = [
  { side: 'left', label: 'Split left' },
  { side: 'right', label: 'Split right' },
  { side: 'top', label: 'Split above' },
  { side: 'bottom', label: 'Split below' }
]

function ArrangeItem({
  disabled,
  onClick,
  children
}: {
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Menu.Item
      className="!text-foreground hover:!bg-background"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Menu.Item>
  )
}

function TabOrderActions({
  siblings,
  activeId,
  move
}: {
  siblings: { id: string }[]
  activeId: string | null
  move: (beforeId?: string) => void
}): React.JSX.Element {
  const index = siblings.findIndex(({ id }) => id === activeId)
  return (
    <>
      <ArrangeItem disabled={index <= 0} onClick={() => move(siblings[index - 1]?.id)}>
        Move tab left
      </ArrangeItem>
      <ArrangeItem
        disabled={index < 0 || index === siblings.length - 1}
        onClick={() => move(siblings[index + 2]?.id)}
      >
        Move tab right
      </ArrangeItem>
    </>
  )
}

function ArrangeActions({
  group,
  tabs
}: {
  group: WorkspaceGroup
  tabs: WorkspaceTabs
}): React.JSX.Element {
  const siblings = tabs.session.tabs.filter(({ groupId }) => groupId === group.id)
  const groups = workspaceGroups(tabs.session.layout)
  const move = (beforeId?: string, side?: SplitSide, groupId = group.id): void => {
    if (group.activeId) tabs.drop({ tabId: group.activeId }, groupId, beforeId, side)
  }
  return (
    <>
      <TabOrderActions siblings={siblings} activeId={group.activeId} move={move} />
      <Menu.Divider className="!border-foreground-secondary/20" />
      {splitActions.map(({ side, label }) => (
        <ArrangeItem
          key={side}
          disabled={siblings.length < 2}
          onClick={() => move(undefined, side)}
        >
          {label}
        </ArrangeItem>
      ))}
      {groups.map(
        (target, index) =>
          target.id !== group.id && (
            <ArrangeItem key={target.id} onClick={() => move(undefined, undefined, target.id)}>
              Move to group {index + 1}
            </ArrangeItem>
          )
      )}
    </>
  )
}

export default function WorkspaceGroupControls({
  group,
  tabs
}: {
  group: WorkspaceGroup
  tabs: WorkspaceTabs
}): React.JSX.Element {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon
          aria-label="Arrange tabs"
          className="!bg-background-secondary !text-foreground hover:!bg-background"
          disabled={!group.activeId}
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
