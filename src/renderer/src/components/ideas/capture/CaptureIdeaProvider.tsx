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
  const lastFocus = useRef<HTMLElement | null>(null)
  const returnTarget = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (
        target.closest('[data-capture-idea-dialog]') ||
        target.closest('[data-application-menu]') ||
        target.closest('aside[aria-label="Main navigation"]')
      )
        return
      lastFocus.current = target
    }
    document.addEventListener('focusin', onFocusIn, true)
    return () => document.removeEventListener('focusin', onFocusIn, true)
  }, [])

  const remember = useCallback((): void => {
    const previous = lastFocus.current
    if (previous?.isConnected && !previous.closest('[hidden]')) {
      returnTarget.current = previous
      return
    }
    const panel = visibleTabPanel()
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

interface CaptureIdeaController {
  opened: boolean
  initialDraft: CaptureIdeaDraft
  savedNotice: { ideaId: string; key: number } | null
  openCapture: CaptureIdea
  onDraftChange: (patch: Partial<CaptureIdeaDraft>) => void
  onClose: () => void
  onSaved: (ideaId: string, mode: CaptureSaveMode) => void
  onOpenSaved: () => void
  onDismissSaved: () => void
}

function useCaptureIdeaController(tabs: WorkbenchTabs): CaptureIdeaController {
  const [opened, setOpened] = useState(false)
  const [initialDraft, setInitialDraft] = useState<CaptureIdeaDraft>(emptyDraft)
  const draftRef = useRef<CaptureIdeaDraft>(initialDraft)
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
      if (options?.description !== undefined || options?.projectId !== undefined) {
        draftRef.current = {
          ...emptyDraft(),
          description: options.description ?? '',
          projectId: options.projectId ?? null
        }
      }
      setInitialDraft({ ...draftRef.current })
      setOpened(true)
    },
    [focusReturn]
  )

  const onDraftChange = useCallback((patch: Partial<CaptureIdeaDraft>): void => {
    draftRef.current = { ...draftRef.current, ...patch }
  }, [])

  const onClose = useCallback((): void => {
    setOpened(false)
    focusReturn.restore()
  }, [focusReturn])

  const onSaved = useCallback(
    (ideaId: string, mode: CaptureSaveMode): void => {
      draftRef.current = emptyDraft()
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

  const onOpenSaved = useCallback((): void => {
    if (!savedNotice) return
    const { ideaId } = savedNotice
    setSavedNotice(null)
    openIdeaTab(latestTabs.current, ideaId, false)
  }, [savedNotice])

  return {
    opened,
    initialDraft,
    savedNotice,
    openCapture,
    onDraftChange,
    onClose,
    onSaved,
    onOpenSaved,
    onDismissSaved: () => setSavedNotice(null)
  }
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
  const controller = useCaptureIdeaController(tabs)
  return (
    <CaptureIdeaContext.Provider value={controller.openCapture}>
      {children}
      {controller.opened && (
        <Suspense fallback={null}>
          <CaptureIdeaDialog
            opened={controller.opened}
            draft={controller.initialDraft}
            projects={projects}
            onDraftChange={controller.onDraftChange}
            onClose={controller.onClose}
            onSaved={controller.onSaved}
          />
        </Suspense>
      )}
      {controller.savedNotice && (
        <IdeaSavedNotice
          key={controller.savedNotice.key}
          onOpen={controller.onOpenSaved}
          onDismiss={controller.onDismissSaved}
        />
      )}
    </CaptureIdeaContext.Provider>
  )
}
