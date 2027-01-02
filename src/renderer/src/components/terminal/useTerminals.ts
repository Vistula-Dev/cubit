import { useMantineColorScheme } from '@mantine/core'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import {
  addPane,
  cycleFrom,
  focusPane,
  removePane,
  selectGroup,
  type TerminalGroup as PaneGroup,
  type TerminalLayout
} from '../../models/terminalLayout'
import { terminalOptions } from '../../models/terminalOptions'
import type { TerminateSessionQuestionProps } from './TerminateSessionQuestion'
import type { TerminalSessionInfo, TerminalScope } from '../../../../shared/terminal'
import { TerminalInstance } from './TerminalInstance'
import type { WindowStateAccess } from '../workbench/useWorkbenchTabs'
import { useSettings } from '../workbench/useSettings'
import { useTerminalShells, type TerminalShells } from './useTerminalShells'

export type TerminalGroup = PaneGroup<TerminalInstance>

export interface Terminals extends TerminalShells {
  question?: TerminateSessionQuestionProps
  groups: TerminalGroup[]
  projectGroups: TerminalGroup[]
  group?: TerminalGroup
  active?: TerminalInstance
  busy: boolean
  create: (split?: boolean, profileId?: string | null, target?: TerminalInstance) => Promise<void>
  close: (instance: TerminalInstance) => void
  select: (id: string) => void
  focus: (instance: TerminalInstance) => void
  cycle: (step: number, panes?: boolean) => void
}

export function useTerminals(
  scope: TerminalScope | undefined,
  open: boolean,
  onClose: () => void,
  { getWindowState, setWindowState }: WindowStateAccess
): Terminals {
  const shells = useTerminalShells()
  const sessions = useRef<TerminalSessionInfo[]>([])
  useEffect(
    () =>
      window.api.terminal.onSessions((list) => {
        sessions.current = list
      }),
    []
  )
  const [terminating, setTerminating] = useState<{
    instance: TerminalInstance
    session: TerminateSessionQuestionProps['session']
  }>()
  const [layout, setLayout] = useState<TerminalLayout<TerminalInstance>>({
    groups: [],
    selected: {}
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const currentProject = useRef(scope?.projectId)
  useEffect(() => {
    currentProject.current = scope?.projectId
  }, [scope?.projectId])
  const pending = useRef(false)
  const instances = useRef(new Set<TerminalInstance>())
  const mounted = useRef(true)
  const {
    reply: { settings }
  } = useSettings()
  const fontFamily = settings['terminal.fontFamily']
  const fontSize = settings['terminal.fontSize']
  const cursorBlink = settings['terminal.cursorBlink']
  const scrollback = settings['terminal.scrollback']
  const { colorScheme } = useMantineColorScheme()
  const options = useMemo(
    () =>
      terminalOptions(
        {
          'terminal.fontFamily': fontFamily,
          'terminal.fontSize': fontSize,
          'terminal.cursorBlink': cursorBlink,
          'terminal.scrollback': scrollback
        },
        colorScheme
      ),
    [colorScheme, fontFamily, fontSize, cursorBlink, scrollback]
  )
  const projectGroups = layout.groups.filter(
    (group) => group.panes[0]?.scope.projectId === scope?.projectId
  )
  const group =
    projectGroups.find(({ id }) => id === layout.selected[scope?.projectId ?? '']) ??
    projectGroups[0]
  const active = group?.panes.find(({ id }) => id === group.activeId) ?? group?.panes[0]

  useEffect(() => {
    for (const instance of instances.current) {
      instance.terminal.options = options
      instance.fit()
    }
  }, [options])

  useEffect(() => {
    mounted.current = true
    const live = instances.current
    return () => {
      mounted.current = false
      for (const instance of live) instance.dispose()
      live.clear()
    }
  }, [])

  const close = useCallback(
    (instance: TerminalInstance, hideEmpty = true): void => {
      setTerminating((current) => (current?.instance === instance ? undefined : current))
      instance.dispose()
      instances.current.delete(instance)
      const { projectId } = instance.scope
      if (
        hideEmpty &&
        ![...instances.current].some((other) => other.scope.projectId === projectId)
      ) {
        setWindowState((current) => {
          const selectedShells = { ...current.selectedShells }
          delete selectedShells[projectId]
          return { ...current, selectedShells }
        })
        if (currentProject.current === projectId) onClose()
      }
      setLayout((current) => removePane(current, instance.id))
    },
    [onClose, setWindowState]
  )

  const create = async (
    split = false,
    profileId?: string | null,
    target?: TerminalInstance
  ): Promise<void> => {
    const targetGroup = target ? layout.groups.find((item) => item.panes.includes(target)) : group
    const targetScope = target?.scope ?? scope
    const shell = shells.shells.find(
      ({ id }) => id === (profileId === undefined ? shells.shellId : profileId)
    )
    if (!targetScope || !shell || pending.current) return
    pending.current = true
    setBusy(true)
    setError(null)
    const instance = new TerminalInstance(targetScope, shell, options)
    instances.current.add(instance)
    instance.onExit = () => close(instance)
    setLayout((current) => addPane(current, instance, split ? targetGroup?.id : undefined))
    const failure = await instance.start().catch(() => 'Terminal could not open.')
    pending.current = false
    if (!mounted.current) {
      if (failure) instance.dispose()
      return
    }
    setBusy(false)
    if (!failure) return
    setError(failure)
    close(instance, false)
  }

  // An open panel without a terminal opens one. After a failure it waits for another context.
  const previousContext = useRef<string | undefined>(undefined)
  const context = open && scope ? `${scope.projectId}:${scope.workItemId ?? ''}` : undefined
  const missing = !!context && !projectGroups.length && !!shells.shells.length && !busy
  const createFirst = useEffectEvent(() => {
    // After a restart, the first terminal of a Project uses the shell that was selected there.
    const saved = scope && getWindowState().selectedShells[scope.projectId]
    void create(false, shells.shells.find(({ id }) => id === saved)?.id)
  })
  useEffect(() => {
    const changed = previousContext.current !== context
    previousContext.current = context
    if (missing && (!error || changed)) createFirst()
  }, [context, missing, error])

  const activeProjectId = active?.scope.projectId
  const activeShellId = active?.shell.id
  useEffect(() => {
    if (!activeProjectId || !activeShellId) return
    setWindowState((current) => ({
      ...current,
      selectedShells: { ...current.selectedShells, [activeProjectId]: activeShellId }
    }))
  }, [activeProjectId, activeShellId, setWindowState])

  const select = (id: string): void => {
    if (scope) setLayout((current) => selectGroup(current, scope.projectId, id))
  }
  const focus = (instance: TerminalInstance): void => {
    setLayout((current) => focusPane(current, instance.id))
    instance.terminal.focus()
  }
  const requestedGroup = useRef<string | null>(null)
  useEffect(() => {
    if (!requestedGroup.current) return
    if (open && group?.id === requestedGroup.current) active?.terminal.focus()
    requestedGroup.current = null
  }, [active, group?.id, open])
  const cycle = (step: number, panes = false): void => {
    if (panes) {
      const pane = cycleFrom(group?.panes ?? [], active?.id, step)
      if (pane) focus(pane)
    } else {
      const next = cycleFrom(projectGroups, group?.id, step)
      if (next) {
        requestedGroup.current = next.id
        select(next.id)
      }
    }
  }
  const info = (instance: TerminalInstance): TerminalSessionInfo | undefined =>
    sessions.current.find((session) => session.sessionId === instance.sessionId)
  return {
    ...shells,
    question: terminating
      ? {
          session: terminating.session,
          onConfirm: () => close(terminating.instance),
          onCancel: () => setTerminating(undefined)
        }
      : undefined,
    error: error ?? shells.error,
    groups: layout.groups,
    projectGroups,
    group,
    active,
    busy,
    create,
    close(instance) {
      const session = info(instance)
      if (session?.state === 'idle') close(instance)
      else
        setTerminating({
          instance,
          session: session ?? { state: 'unknown', shell: instance.shell, title: '' }
        })
    },
    select,
    focus,
    cycle
  }
}
