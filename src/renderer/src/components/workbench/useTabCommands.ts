import { activeTabId } from '../../models/workbenchTabs'
import { adjacentGroup, type WorkbenchPreset } from './workbenchActions'
import type { WorkbenchTabs } from './useWorkbenchTabs'
import { useWorkbenchCommands } from './useWorkbenchCommands'
import type { WorkbenchCommand } from './workbenchCommandDefinitions'

export function useTabCommands(tabs: WorkbenchTabs): void {
  const id = activeTabId(tabs.session)
  const tab = tabs.session.tabs.find((entry) => entry.id === id)
  const group = tabs.session.activeGroupId
  const tabAction = (
    run: (id: string) => void,
    { duringTransfer = false } = {}
  ): Pick<WorkbenchCommand, 'run' | 'enabled'> => ({
    enabled: !!id && !tabs.pending && (duringTransfer || !tabs.transferring.has(id)),
    run: () => {
      if (id) run(id)
    }
  })
  const layouts = [
    'single',
    'columns',
    'rows',
    'threeColumns',
    'grid'
  ] as const satisfies readonly WorkbenchPreset[]
  useWorkbenchCommands([
    {
      id: 'file.saveAll',
      enabled: !tabs.pending && !tabs.transferring.size && tabs.session.tabs.length > 0,
      run: tabs.saveAll
    },
    {
      id: 'file.closeWindow',
      enabled: !tabs.pending && !tabs.transferring.size,
      run: () => void window.api.workspace.requestClose()
    },
    {
      id: 'view.keepOpen',
      ...tabAction(tabs.promote),
      enabled: !!tab?.temporary && !tabs.pending && !tabs.transferring.has(tab.id)
    },
    { id: 'view.moveTabToWindow', ...tabAction((id) => tabs.detach([id])) },
    { id: 'file.close', ...tabAction(tabs.close) },
    {
      id: 'file.closeOthers',
      ...tabAction((id) => tabs.close(id, 'others'), { duringTransfer: true })
    },
    { id: 'file.closeAll', ...tabAction((id) => tabs.close(id, 'all'), { duringTransfer: true }) },
    {
      id: 'file.reopen',
      enabled: !!tabs.session.closedTabs?.length && !tabs.pending,
      run: tabs.reopen
    },
    {
      id: 'view.split',
      ...tabAction((id) => tabs.drop({ tabId: id }, { groupId: group, side: 'right', copy: true }))
    },
    {
      id: 'view.splitInside',
      label: tab?.innerView ? 'Join Editor in Group' : 'Split Editor in Group',
      ...tabAction(tabs.splitInside)
    },
    {
      id: 'view.maximize',
      label: tabs.session.maximizedGroupId ? 'Restore Group Sizes' : 'Maximize Group',
      enabled: !!id,
      run: () => tabs.maximize(group)
    },
    ...layouts.map((preset): WorkbenchCommand => ({
      id: `view.${preset}`,
      run: () => tabs.preset(preset)
    })),
    { id: 'go.previousTab', enabled: !!id, run: () => tabs.adjacent(-1) },
    { id: 'go.nextTab', enabled: !!id, run: () => tabs.adjacent(1) },
    {
      id: 'go.previousGroup',
      enabled: !!adjacentGroup(tabs.session, 'left'),
      run: () => tabs.focusGroup('left')
    },
    {
      id: 'go.nextGroup',
      enabled: !!adjacentGroup(tabs.session, 'right'),
      run: () => tabs.focusGroup('right')
    }
  ])
}
