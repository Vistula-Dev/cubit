import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  SupportingPanelControls,
  SupportingPanelContent,
  SupportingPanelSection
} from '../components/workbench/supportingPanelContext'
import { workbenchCommands } from '../components/workbench/WorkbenchCommands'
import { SupportingPanelTabs } from './SupportingPanelTabs'
import {
  activeTabId,
  emptyWorkbench,
  focusTab,
  openTab,
  moveTab,
  type WorkbenchSession
} from '../models/workbenchTabs'
import {
  closeCandidates,
  closeWorkbenchTabs,
  pinTab,
  reopenTab
} from '../components/workbench/workbenchActions'
import type { TabStripControls } from '../components/workbench/WorkbenchTabStrip'

export function useSupportingTabs(
  contextKey: string,
  sections: SupportingPanelSection[],
  onShow: () => void
): { controls: SupportingPanelControls; tabs: React.ReactNode } {
  const [contexts, setContexts] = useState<Record<string, WorkbenchSession>>({})
  const idFor = (key: string): string => `support:${contextKey}:${key}`
  const initialSections = sections.filter((section) => section.initial !== false)
  const opened = initialSections.reduce(
    (session, section) =>
      openTab(session, { kind: 'supporting', entityId: section.id }, idFor(section.id), {
        permanent: true
      }),
    emptyWorkbench
  )
  const initial = initialSections[0] ? focusTab(opened, idFor(initialSections[0].id)) : opened
  const current = contexts[contextKey] ?? initial
  const update = (change: (state: WorkbenchSession) => WorkbenchSession): void =>
    setContexts((all) => ({ ...all, [contextKey]: change(all[contextKey] ?? initial) }))
  const selected = activeTabId(current)
  const sources = useRef(new Map<string, { element: HTMLElement; tabId?: string }>())
  const returning = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const target = returning.current
    if (!target) return
    returning.current = null
    target.focus({ preventScroll: true })
    if (document.activeElement !== target) workbenchCommands.execute('go.focusEditor')
  }, [current])
  const close: TabStripControls['close'] = (id, scope = 'tab') => {
    const ids = closeCandidates(current, id, scope).map((tab) => tab.id)
    const source = selected && ids.includes(selected) ? sources.current.get(selected) : undefined
    for (const closing of ids) sources.current.delete(closing)
    returning.current = source?.element ?? null
    update((state) => {
      const next = closeWorkbenchTabs(state, ids)
      return source?.tabId && next.tabs.some((tab) => tab.id === source.tabId)
        ? focusTab(next, source.tabId)
        : next
    })
  }
  const controls: SupportingPanelControls = {
    show: (preview) => {
      const section = sections.find((section) => section.id === preview.id)
      const key = section?.id ?? `preview:${preview.id ?? preview.title}`
      const element = document.activeElement
      if (!section && element instanceof HTMLElement && element !== document.body) {
        const tabId = current.tabs.find((tab) =>
          document.getElementById(`panel-${tab.id}`)?.contains(element)
        )?.id
        sources.current.set(idFor(key), { element, tabId })
      }
      update((state) => {
        const next = openTab(state, { kind: 'supporting', entityId: key }, idFor(key), {
          permanent: true
        })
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
      if (selected) close(selected)
    }
  }
  const controlsRef = useRef(controls)
  useLayoutEffect(() => {
    controlsRef.current = controls
  })
  const stableControls = useMemo<SupportingPanelControls>(
    () => ({
      show: (content) => controlsRef.current.show(content),
      replace: (content) => controlsRef.current.replace(content),
      clear: () => controlsRef.current.clear()
    }),
    []
  )
  const management: TabStripControls = {
    session: current,
    focus: (id) => update((state) => focusTab(state, id)),
    close,
    pin: (id) => update((state) => pinTab(state, id)),
    promote: () => {},
    reopen: () => update(reopenTab),
    drop: (drag, { groupId, beforeId }) => {
      if (!('tabId' in drag)) return
      update((state) => {
        const active = activeTabId(state)
        const moved = moveTab(state, drag.tabId, { groupId, beforeId })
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
    controls: stableControls,
    tabs: (
      <SupportingPanelTabs
        key={contextKey}
        tabs={management}
        panels={panels}
        sections={sections}
        onAdd={(section) =>
          update((state) =>
            openTab(state, { kind: 'supporting', entityId: section.id }, idFor(section.id), {
              permanent: true
            })
          )
        }
      />
    )
  }
}
