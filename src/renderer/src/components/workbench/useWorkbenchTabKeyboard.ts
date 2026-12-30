import { adjacentGroup } from './workbenchActions'
import { activeTabId, moveTab, workbenchGroups, type SplitSide } from '../../models/workbenchTabs'
import { useWorkbenchCommands } from './useWorkbenchCommands'
import type { WorkbenchCommand, WorkbenchCommandId } from './workbenchCommandDefinitions'
import type { WorkbenchTabs } from './useWorkbenchTabs'

const groupFocusCommands = [
  'go.focusGroup1',
  'go.focusGroup2',
  'go.focusGroup3',
  'go.focusGroup4',
  'go.focusGroup5',
  'go.focusGroup6',
  'go.focusGroup7',
  'go.focusGroup8',
  'go.focusGroup9'
] as const satisfies readonly WorkbenchCommandId[]

const moveGroupCommands: readonly [WorkbenchCommandId, SplitSide][] = [
  ['view.moveTabToGroupLeft', 'left'],
  ['view.moveTabToGroupRight', 'right'],
  ['view.moveTabToGroupUp', 'top'],
  ['view.moveTabToGroupDown', 'bottom']
]

/** Moves the active tab one place within its group. */
function reorder({ session, setSession }: WorkbenchTabs, id: string, step: 1 | -1): void {
  const siblings = session.tabs.filter((tab) => tab.groupId === session.activeGroupId)
  const index = siblings.findIndex((tab) => tab.id === id)
  if (!siblings[index + step]) return
  const beforeId = siblings[step === 1 ? index + 2 : index - 1]?.id
  setSession((current) => moveTab(current, id, { groupId: current.activeGroupId, beforeId }))
}

function focusNumberedGroup({ session, setSession, focus }: WorkbenchTabs, index: number): void {
  const group = workbenchGroups(session.layout)[index]
  if (!group) return
  if (group.activeId) focus(group.activeId)
  else setSession((current) => ({ ...current, activeGroupId: group.id }))
}

/** Registers keyboard-accessible workspace tab and group commands with the command registry. */
export function useWorkbenchTabKeyboard(tabs: WorkbenchTabs): void {
  const { session } = tabs
  const id = activeTabId(session)
  const groups = workbenchGroups(session.layout)
  const hasTab = !!id && !tabs.pending && !tabs.transferring.has(id)

  const commands: WorkbenchCommand[] = [
    {
      id: 'file.closeGroup',
      enabled: hasTab,
      run: () => {
        if (id) tabs.close(id, 'group')
      }
    },
    {
      id: 'view.moveTabLeft',
      enabled: hasTab,
      run: () => {
        if (id) reorder(tabs, id, -1)
      }
    },
    {
      id: 'view.moveTabRight',
      enabled: hasTab,
      run: () => {
        if (id) reorder(tabs, id, 1)
      }
    },
    ...moveGroupCommands.map(([commandId, side]): WorkbenchCommand => {
      const target = id ? adjacentGroup(session, side) : undefined
      return {
        id: commandId,
        enabled: hasTab && !!target,
        run: () => {
          if (id && target) tabs.drop({ tabId: id }, { groupId: target })
        }
      }
    }),
    {
      id: 'view.pinTab',
      enabled: hasTab,
      run: () => {
        if (id) tabs.pin(id)
      }
    },
    {
      id: 'view.copyTabToWindow',
      enabled: hasTab,
      run: () => {
        if (id) tabs.detach([id], true)
      }
    },
    {
      id: 'go.groupUp',
      enabled: !tabs.pending && !!adjacentGroup(session, 'top'),
      run: () => tabs.focusGroup('top')
    },
    {
      id: 'go.groupDown',
      enabled: !tabs.pending && !!adjacentGroup(session, 'bottom'),
      run: () => tabs.focusGroup('bottom')
    },
    ...groupFocusCommands.map((commandId, index): WorkbenchCommand => ({
      id: commandId,
      enabled: !tabs.pending && !!groups[index],
      run: () => focusNumberedGroup(tabs, index)
    })),
    {
      id: 'go.focusPrimaryPane',
      enabled: !!id && !tabs.pending,
      run: () => {
        if (id) document.getElementById(`panel-${id}`)?.focus()
      }
    },
    {
      id: 'go.focusSecondaryPane',
      enabled: !!id && !tabs.pending,
      run: () => {
        if (id) document.getElementById(`panel-${id}-inner`)?.focus()
      }
    }
  ]

  useWorkbenchCommands(commands)
}
