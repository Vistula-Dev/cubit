import { useState } from 'react'
import type {
  SupportingPanelControls,
  SupportingPanelContent,
  SupportingPanelSection
} from './supportingPanelContext'
import { SupportingPanelTabs } from './SupportingPanelTabs'
import {
  activeTabId,
  emptyWorkspace,
  focusTab,
  openTab,
  moveTab,
  type WorkspaceSession
} from '../../models/workspaceTabs'
import {
  closeCandidates,
  closeWorkspaceTabs,
  pinTab,
  reopenTab
} from '../../models/workspaceActions'
import type { TabStripControls } from './WorkspaceTabs'

export function useSupportingTabs(
  contextKey: string,
  sections: SupportingPanelSection[],
  onShow: () => void
): { controls: SupportingPanelControls; tabs: React.ReactNode } {
  const [contexts, setContexts] = useState<Record<string, WorkspaceSession>>({})
  const idFor = (key: string): string => `support:${contextKey}:${key}`
  const initialSections = sections.filter((section) => section.initial !== false)
  const opened = initialSections.reduce(
    (session, section) =>
      openTab(session, { kind: 'supporting', entityId: section.id }, true, idFor(section.id)),
    emptyWorkspace
  )
  const initial = initialSections[0] ? focusTab(opened, idFor(initialSections[0].id)) : opened
  const current = contexts[contextKey] ?? initial
  const update = (change: (state: WorkspaceSession) => WorkspaceSession): void =>
    setContexts((all) => ({ ...all, [contextKey]: change(all[contextKey] ?? initial) }))
  const selected = activeTabId(current)
  const controls: SupportingPanelControls = {
    show: (preview) => {
      const section = sections.find((section) => section.id === preview.id)
      const key = section?.id ?? `preview:${preview.id ?? preview.title}`
      update((state) => {
        const next = openTab(state, { kind: 'supporting', entityId: key }, true, idFor(key))
        if (section) return next
        return {
          ...next,
          tabs: next.tabs.map((tab) =>
            tab.id === activeTabId(next) ? { ...tab, values: { preview } } : tab
          )
        }
      })
      onShow()
    },
    replace: (preview) =>
      update((state) => ({
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === activeTabId(state) && tab.values.preview
            ? { ...tab, values: { preview } }
            : tab
        )
      })),
    clear: () => {
      if (selected) update((state) => closeWorkspaceTabs(state, [selected]))
    }
  }
  const management: TabStripControls = {
    session: current,
    focus: (id) => update((state) => focusTab(state, id)),
    close: (id, scope = 'tab') =>
      update((state) =>
        closeWorkspaceTabs(
          state,
          closeCandidates(state, id, scope).map((tab) => tab.id)
        )
      ),
    pin: (id) => update((state) => pinTab(state, id)),
    promote: () => {},
    reopen: () => update(reopenTab),
    drop: (drag, groupId, beforeId) => {
      if (!('tabId' in drag)) return
      update((state) => {
        const active = activeTabId(state)
        const moved = moveTab(state, drag.tabId, groupId, beforeId)
        return active ? focusTab(moved, active) : moved
      })
    }
  }
  const panels = current.tabs.flatMap((tab) => {
    const content = tab.values.preview as SupportingPanelContent | undefined
    const key = tab.content.kind === 'supporting' ? tab.content.entityId : null
    const section = sections.find((section) => section.id === key)
    const panel = content ?? section
    return panel ? [{ ...panel, id: tab.id }] : []
  })
  return {
    controls,
    tabs: (
      <SupportingPanelTabs
        key={contextKey}
        tabs={management}
        panels={panels}
        sections={sections}
        onAdd={(section) =>
          update((state) =>
            openTab(state, { kind: 'supporting', entityId: section.id }, true, idFor(section.id))
          )
        }
      />
    )
  }
}
