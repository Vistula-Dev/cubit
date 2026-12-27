import { memo, useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import { activeTabId, workbenchGroups, type WorkbenchTab } from '../../models/workbenchTabs'
import { SupportingPanelContext, type SupportingPanelControls } from './supportingPanelContext'
import { TabContext, type TabControls } from './tabContext'
import type { WorkbenchTabs } from './useWorkbenchTabs'
import { usePaneScrollRestoration } from './usePaneScrollRestoration'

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
  tab: WorkbenchTab,
  tabs: WorkbenchTabs,
  active: boolean,
  focused: boolean,
  inner = false
): TabControls {
  const {
    getValue: readValue,
    getLatestValue: readLatestValue,
    setValue: writeValue,
    queueValue: queueTabValue,
    subscribeValues,
    getDraft: readDraft,
    queueDraft: queueTabDraft,
    setDraft: writeDraft,
    registerGuard: registerTabGuard
  } = tabs
  const getDraft = useCallback(() => readDraft(tab.id, inner), [readDraft, tab.id, inner])
  const queueDraft = useCallback(
    (read: () => string) => queueTabDraft(tab.id, inner, read),
    [queueTabDraft, tab.id, inner]
  )
  const setDraft = useCallback(
    (html: string) => writeDraft(tab.id, inner, html),
    [writeDraft, tab.id, inner]
  )
  const setValue = useCallback<TabControls['setValue']>(
    (key, value) => {
      writeValue(tab.id, inner, key, value)
    },
    [tab.id, writeValue, inner]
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
      queueDraft,
      setDraft,
      queueValue: (key: string, value: unknown) => queueTabValue(tab.id, inner, key, value),
      getValue: (key: string) => readValue(tab.id, inner, key),
      getLatestValue: (key: string) => readLatestValue(tab.id, inner, key),
      subscribeValues,
      values: inner ? (tab.innerView?.values ?? {}) : tab.values,
      setValue,
      registerGuard
    }),
    [
      active,
      focused,
      getDraft,
      queueDraft,
      setDraft,
      readValue,
      readLatestValue,
      queueTabValue,
      subscribeValues,
      tab.id,
      tab.values,
      tab.innerView?.values,
      setValue,
      registerGuard,
      inner
    ]
  )
}

const VisibleContents = memo(
  function VisibleContents({ children }: { active: boolean; children: React.ReactNode }) {
    return <>{children}</>
  },
  (previous, next) => !previous.active && !next.active
)

export function WorkbenchTabPane({
  tab,
  tabs,
  children,
  style,
  inner = false
}: {
  tab: WorkbenchTab
  tabs: WorkbenchTabs
  children: React.ReactNode
  style: React.CSSProperties
  inner?: boolean
}): React.JSX.Element {
  const active =
    workbenchGroups(tabs.session.layout).find(({ id }) => id === tab.groupId)?.activeId ===
      tab.id &&
    (!tabs.session.maximizedGroupId || tabs.session.maximizedGroupId === tab.groupId)
  const focused =
    activeTabId(tabs.session) === tab.id &&
    (inner ? tabs.session.innerFocusedId === tab.id : tabs.session.innerFocusedId !== tab.id)
  const supportingPanel = useTabSupportingPanel(focused)
  const controls = useTabControls(tab, tabs, active, focused, inner)
  const { pane, userControlled, takeControl } = usePaneScrollRestoration(
    active,
    controls.values.scrollTop
  )
  return (
    <TabContext.Provider value={controls}>
      <SupportingPanelContext.Provider value={supportingPanel}>
        <div
          aria-labelledby={`tab-${tab.id}`}
          className="absolute min-h-0 min-w-0 overflow-auto bg-background p-6"
          data-workbench-group={tab.groupId}
          style={style}
          onFocusCapture={() => {
            if (!focused) tabs.focusView(tab.id, inner)
          }}
          onPointerDownCapture={() => {
            takeControl()
            if (!focused) tabs.focusView(tab.id, inner)
          }}
          onWheelCapture={takeControl}
          onTouchMoveCapture={takeControl}
          onKeyDownCapture={takeControl}
          onKeyUpCapture={(event) => {
            // Tab pressed outside the pane may have scrolled it to the field it focused.
            if (event.key !== 'Tab') return
            takeControl()
            controls.queueValue('scrollTop', event.currentTarget.scrollTop)
          }}
          hidden={!active}
          id={`panel-${tab.id}${inner ? '-inner' : ''}`}
          ref={pane}
          role="tabpanel"
          tabIndex={0}
          onScroll={(event) => {
            if (active && userControlled.current && event.target === event.currentTarget)
              controls.queueValue('scrollTop', event.currentTarget.scrollTop)
          }}
        >
          <VisibleContents active={active}>{children}</VisibleContents>
        </div>
      </SupportingPanelContext.Provider>
    </TabContext.Provider>
  )
}
