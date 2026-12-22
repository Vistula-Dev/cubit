import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { activeTabId, workspaceGroups, type WorkspaceTab } from '../../models/workspaceTabs'
import {
  SupportingPanelContext,
  type SupportingPanelControls
} from '../workbench/supportingPanelContext'
import { TabContext, type TabControls } from '../workbench/tabContext'
import type { WorkspaceTabs } from './useWorkspaceTabs'

function useTabSupportingPanel(active: boolean): SupportingPanelControls | null {
  const parent = useContext(SupportingPanelContext)
  const activeRef = useRef(active)
  const parentRef = useRef(parent)
  const available = parent !== null
  useLayoutEffect(() => {
    activeRef.current = active
    parentRef.current = parent
  }, [active, parent])
  return useMemo(
    () =>
      available
        ? {
            show: (content) => {
              if (activeRef.current) parentRef.current?.show(content)
            },
            replace: (content) => {
              if (activeRef.current) parentRef.current?.replace(content)
            },
            clear: () => {
              if (activeRef.current) parentRef.current?.clear()
            }
          }
        : null,
    [available]
  )
}

function useTabControls(
  tab: WorkspaceTab,
  tabs: WorkspaceTabs,
  active: boolean,
  focused: boolean,
  inner = false
): TabControls {
  const {
    setSession,
    getDraft: readDraft,
    setDraft: writeDraft,
    registerGuard: registerTabGuard
  } = tabs
  const getDraft = useCallback(() => readDraft(tab.id, inner), [readDraft, tab.id, inner])
  const setDraft = useCallback(
    (html: string) => writeDraft(tab.id, inner, html),
    [writeDraft, tab.id, inner]
  )
  const setValue = useCallback<TabControls['setValue']>(
    (key, value) => {
      setSession((current) => {
        const target = current.tabs.find(({ id }) => id === tab.id)
        if (!target) return current
        const values = inner ? (target.innerView?.values ?? {}) : target.values
        const next = typeof value === 'function' ? value(values[key]) : value
        if (Object.is(next, values[key])) return current
        return {
          ...current,
          tabs: current.tabs.map((item) =>
            item.id === tab.id
              ? inner && item.innerView
                ? { ...item, innerView: { ...item.innerView, values: { ...values, [key]: next } } }
                : { ...item, values: { ...values, [key]: next } }
              : item
          )
        }
      })
    },
    [tab.id, setSession, inner]
  )
  const registerGuard = useCallback<TabControls['registerGuard']>(
    (key, guard) => registerTabGuard(tab.id, inner ? `inner:${key}` : key, guard),
    [tab.id, registerTabGuard, inner]
  )
  return useMemo(
    () => ({
      active,
      focused,
      getDraft,
      setDraft,
      values: inner ? (tab.innerView?.values ?? {}) : tab.values,
      setValue,
      registerGuard
    }),
    [
      active,
      focused,
      getDraft,
      setDraft,
      tab.values,
      tab.innerView?.values,
      setValue,
      registerGuard,
      inner
    ]
  )
}

export function WorkspaceTabPane({
  tab,
  tabs,
  children,
  style,
  inner = false
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  children: React.ReactNode
  style: React.CSSProperties
  inner?: boolean
}): React.JSX.Element {
  const active =
    workspaceGroups(tabs.session.layout).find(({ id }) => id === tab.groupId)?.activeId ===
      tab.id &&
    (!tabs.session.maximizedGroupId || tabs.session.maximizedGroupId === tab.groupId)
  const focused =
    activeTabId(tabs.session) === tab.id &&
    (inner ? tabs.session.innerFocusedId === tab.id : tabs.session.innerFocusedId !== tab.id)
  const supportingPanel = useTabSupportingPanel(focused)
  const controls = useTabControls(tab, tabs, active, focused, inner)
  const pane = useRef<HTMLDivElement>(null)
  const restored = useRef(false)
  useEffect(() => {
    if (!active || !pane.current || restored.current) return
    pane.current.scrollTop =
      typeof controls.values.scrollTop === 'number' ? controls.values.scrollTop : 0
    restored.current = true
  }, [active, controls.values.scrollTop])
  return (
    <TabContext.Provider value={controls}>
      <SupportingPanelContext.Provider value={supportingPanel}>
        <div
          aria-labelledby={`tab-${tab.id}`}
          className="absolute min-h-0 min-w-0 overflow-auto bg-background p-6"
          data-workspace-group={tab.groupId}
          style={style}
          onFocusCapture={() => {
            if (!focused) tabs.focusView(tab.id, inner)
          }}
          onPointerDownCapture={() => {
            if (!focused) tabs.focusView(tab.id, inner)
          }}
          hidden={!active}
          id={`panel-${tab.id}${inner ? '-inner' : ''}`}
          ref={pane}
          role="tabpanel"
          tabIndex={0}
          onScroll={(event) => {
            if (event.target === event.currentTarget)
              controls.setValue('scrollTop', event.currentTarget.scrollTop)
          }}
        >
          {children}
        </div>
      </SupportingPanelContext.Provider>
    </TabContext.Provider>
  )
}
