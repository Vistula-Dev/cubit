import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { terminalOptions } from '../../models/terminalOptions'
import type { TerminalScope, TerminalShell } from '../../../../shared/terminal'
import { TerminalInstance } from '../../models/TerminalInstance'
import { useSettings } from '../settings/useSettings'

export interface TerminalGroup {
  id: string
  panes: TerminalInstance[]
  activeId: string
}
interface TerminalLayout {
  groups: TerminalGroup[]
  selected: Record<string, string>
}

export interface Terminals {
  groups: TerminalGroup[]
  projectGroups: TerminalGroup[]
  group?: TerminalGroup
  active?: TerminalInstance
  shells: TerminalShell[]
  shellId: string | null
  setShellId: (id: string | null) => void
  error: string | null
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
  onClose: () => void
): Terminals {
  const [layout, setLayout] = useState<TerminalLayout>({ groups: [], selected: {} })
  const [shells, setShells] = useState<TerminalShell[]>([])
  const [shellId, setShellId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const currentProject = useRef(scope?.projectId)
  useEffect(() => {
    currentProject.current = scope?.projectId
  }, [scope?.projectId])
  const previousContext = useRef<string | undefined>(undefined)
  const pending = useRef(false)
  const instances = useRef(new Set<TerminalInstance>())
  const mounted = useRef(true)
  const {
    reply: { settings }
  } = useSettings()
  const options = useMemo(() => terminalOptions(settings), [settings])
  const projectGroups = layout.groups.filter(
    (group) => group.panes[0]?.scope.projectId === scope?.projectId
  )
  const group =
    projectGroups.find(({ id }) => id === layout.selected[scope?.projectId ?? '']) ??
    projectGroups[0]
  const active = group?.panes.find(({ id }) => id === group.activeId) ?? group?.panes[0]

  useEffect(() => {
    let current = true
    void window.api.terminal
      .request({ action: 'shells' })
      .then((reply) => {
        if (!current) return
        if (!reply.ok) setError(reply.error)
        else {
          setShells(reply.shells ?? [])
          setShellId(reply.shells?.[0]?.id ?? null)
          if (!reply.shells?.length) setError('No supported shells were found.')
        }
      })
      .catch(() => {
        if (current) setError('Could not discover installed shells.')
      })
    return () => {
      current = false
    }
  }, [])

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
      instance.dispose()
      instances.current.delete(instance)
      if (
        hideEmpty &&
        currentProject.current === instance.scope.projectId &&
        ![...instances.current].some((other) => other.scope.projectId === instance.scope.projectId)
      )
        onClose()
      setLayout((current) => ({
        ...current,
        groups: current.groups.flatMap((item) => {
          const panes = item.panes.filter(({ id }) => id !== instance.id)
          return panes.length
            ? [
                {
                  ...item,
                  panes,
                  activeId: panes.some(({ id }) => id === item.activeId)
                    ? item.activeId
                    : panes[0].id
                }
              ]
            : []
        })
      }))
    },
    [onClose]
  )

  const create = async (
    split = false,
    profileId = shellId,
    target?: TerminalInstance
  ): Promise<void> => {
    const targetGroup = target ? layout.groups.find((item) => item.panes.includes(target)) : group
    const targetScope = target?.scope ?? scope
    const shell = shells.find(({ id }) => id === profileId)
    if (!targetScope || !shell || pending.current) return
    pending.current = true
    setBusy(true)
    setError(null)
    const instance = new TerminalInstance(targetScope, shell, options)
    instances.current.add(instance)
    const groupId = split && targetGroup ? targetGroup.id : crypto.randomUUID()
    instance.onExit = () => close(instance)
    setLayout((current) => ({
      selected: { ...current.selected, [targetScope.projectId]: groupId },
      groups:
        split && targetGroup
          ? current.groups.map((item) =>
              item.id === groupId
                ? { ...item, panes: [...item.panes, instance], activeId: instance.id }
                : item
            )
          : [...current.groups, { id: groupId, panes: [instance], activeId: instance.id }]
    }))
    try {
      await instance.start()
    } catch (failure) {
      if (mounted.current) {
        setError(failure instanceof Error ? failure.message : 'Terminal could not open.')
        close(instance, false)
      } else instance.dispose()
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  useEffect(() => {
    const context = open && scope ? `${scope.projectId}:${scope.workItemId ?? ''}` : undefined
    const changed = previousContext.current !== context
    previousContext.current = context
    if (open && scope && !projectGroups.length && shells.length && (!error || changed))
      void create()
  })

  const select = (id: string): void => {
    if (!scope) return
    setLayout((current) => ({
      ...current,
      selected: { ...current.selected, [scope.projectId]: id }
    }))
  }
  const focus = (instance: TerminalInstance): void => {
    setLayout((current) => ({
      ...current,
      groups: current.groups.map((item) =>
        item.panes.includes(instance) ? { ...item, activeId: instance.id } : item
      )
    }))
    instance.terminal.focus()
  }
  const cycle = (step: number, panes = false): void => {
    if (panes && group) {
      const index = group.panes.findIndex(({ id }) => id === active?.id)
      focus(group.panes[(index + step + group.panes.length) % group.panes.length])
    } else if (projectGroups.length) {
      const index = projectGroups.findIndex(({ id }) => id === group?.id)
      select(projectGroups[(index + step + projectGroups.length) % projectGroups.length].id)
    }
  }
  return {
    groups: layout.groups,
    projectGroups,
    group,
    active,
    shells,
    shellId,
    setShellId,
    error,
    busy,
    create,
    close,
    select,
    focus,
    cycle
  }
}
