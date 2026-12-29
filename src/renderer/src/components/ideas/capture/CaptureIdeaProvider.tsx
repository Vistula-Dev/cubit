import { Button, Text } from '@mantine/core'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type { Project } from '../../../../../shared/projects'
import { activeTabId, contentKey } from '../../../models/workbenchTabs'
import { GlobalNotice } from '../../GlobalNoticeStack'
import type { WorkbenchTabs } from '../../workbench/useWorkbenchTabs'
import { ideaTabKeys } from '../ideaViewProps'
import type { CaptureIdeaDraft, CaptureSaveMode } from './CaptureIdeaDialog'
import { CaptureIdeaContext, type CaptureIdea } from './useCaptureIdea'

const CaptureIdeaDialog = lazy(() =>
  import('./CaptureIdeaDialog').then(({ CaptureIdeaDialog }) => ({ default: CaptureIdeaDialog }))
)

function emptyDraft(): CaptureIdeaDraft {
  return {
    ideaId: crypto.randomUUID(),
    description: '',
    title: '',
    titleVisible: false,
    projectId: null
  }
}

function visibleTabPanel(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[aria-label="Workspace editors"] [role="tabpanel"]:not([hidden])'
  )
}

/** Remembers where focus was in the active workspace so closing capture puts it back there. */
function useCaptureFocusReturn(): {
  remember: () => void
  restore: () => void
  clear: () => void
} {
  const lastWorkspaceFocus = useRef<HTMLElement | null>(null)
  const returnTarget = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (target.closest('[data-capture-idea-dialog]') || target.closest('[data-application-menu]'))
        return
      if (target.closest('[aria-label="Workspace editors"]')) lastWorkspaceFocus.current = target
    }
    document.addEventListener('focusin', onFocusIn, true)
    return () => document.removeEventListener('focusin', onFocusIn, true)
  }, [])

  const remember = useCallback((): void => {
    const panel = visibleTabPanel()
    const workspaceTarget = lastWorkspaceFocus.current
    if (workspaceTarget?.isConnected && panel?.contains(workspaceTarget)) {
      returnTarget.current = workspaceTarget
      return
    }
    if (panel) {
      returnTarget.current = panel
      return
    }
    const active = document.activeElement
    returnTarget.current =
      active instanceof HTMLElement && !active.closest('[data-application-menu]') ? active : null
  }, [])

  const restore = useCallback((): void => {
    const target = returnTarget.current
    returnTarget.current = null
    if (!target) return
    requestAnimationFrame(() => {
      if (target.isConnected) target.focus({ preventScroll: true })
    })
  }, [])

  const clear = useCallback((): void => {
    returnTarget.current = null
  }, [])

  return { remember, restore, clear }
}

function IdeaSavedNotice({
  onOpen,
  onDismiss
}: {
  onOpen: () => void
  onDismiss: () => void
}): React.JSX.Element {
  return (
    <GlobalNotice
      role="status"
      dismissLabel="Dismiss saved idea notice"
      onDismiss={onDismiss}
      actions={
        <Button
          size="compact-sm"
          className="!bg-background !text-foreground hover:!bg-foreground-secondary/20"
          onClick={onOpen}
        >
          Open
        </Button>
      }
    >
      <Text size="sm">Idea saved</Text>
    </GlobalNotice>
  )
}

function openIdeaTab(tabs: WorkbenchTabs, ideaId: string, focusComposer: boolean): void {
  const content = { kind: 'idea' as const, entityId: ideaId }
  tabs.open(content, true, activeTabId(tabs.getSession()) ?? undefined)
  if (!focusComposer) return
  const session = tabs.getSession()
  const tab = session.tabs.find(({ id }) => id === activeTabId(session))
  if (!tab || contentKey(tab.content) !== contentKey(content)) return
  tabs.setValue(tab.id, session.innerFocusedId === tab.id, ideaTabKeys.focusComposer, true)
}

export function CaptureIdeaProvider({
  projects,
  tabs,
  children
}: {
  projects: Project[]
  tabs: WorkbenchTabs
  children: ReactNode
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const [draft, setDraft] = useState<CaptureIdeaDraft>(emptyDraft)
  const [savedNotice, setSavedNotice] = useState<{ ideaId: string; key: number } | null>(null)
  const noticeCounter = useRef(0)
  const latestTabs = useRef(tabs)
  useLayoutEffect(() => {
    latestTabs.current = tabs
  }, [tabs])
  const focusReturn = useCaptureFocusReturn()

  const openCapture = useCallback<CaptureIdea>(
    (options) => {
      focusReturn.remember()
      setDraft((current) => ({
        ...current,
        ...(options?.description !== undefined ? { description: options.description } : {}),
        ...(options?.projectId !== undefined ? { projectId: options.projectId } : {})
      }))
      setOpened(true)
    },
    [focusReturn]
  )

  const handleClose = useCallback((): void => {
    setOpened(false)
    focusReturn.restore()
  }, [focusReturn])

  const handleSaved = useCallback(
    (ideaId: string, mode: CaptureSaveMode): void => {
      setDraft(emptyDraft())
      setOpened(false)
      if (mode === 'discuss') {
        focusReturn.clear()
        setSavedNotice(null)
        openIdeaTab(latestTabs.current, ideaId, true)
        return
      }
      setSavedNotice({ ideaId, key: ++noticeCounter.current })
      focusReturn.restore()
    },
    [focusReturn]
  )

  return (
    <CaptureIdeaContext.Provider value={openCapture}>
      {children}
      {opened && (
        <Suspense fallback={null}>
          <CaptureIdeaDialog
            opened={opened}
            draft={draft}
            projects={projects}
            onDraftChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
            onClose={handleClose}
            onSaved={handleSaved}
          />
        </Suspense>
      )}
      {savedNotice && (
        <IdeaSavedNotice
          key={savedNotice.key}
          onOpen={() => {
            const ideaId = savedNotice.ideaId
            setSavedNotice(null)
            openIdeaTab(latestTabs.current, ideaId, false)
          }}
          onDismiss={() => setSavedNotice(null)}
        />
      )}
    </CaptureIdeaContext.Provider>
  )
}
