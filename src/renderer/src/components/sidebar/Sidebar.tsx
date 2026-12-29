import { isMac } from '../../utils/platform'
import { IconButton } from '../IconButton'
import { savedNumber } from '../../utils/savedValues'
import { Group, TextInput } from '@mantine/core'
import { MagnifyingGlassIcon, PlusIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import banner from '../../../../../resources/banner.png'
import { useSavedState } from '../../utils/useSavedState'
import { useSettings } from '../workbench/useSettings'
import { SearchModal } from './SearchModal'
import { openSearch, registerSearchOpener, type SearchModeId } from './search/searchModes'
import { SidebarConversations, type SidebarConversationsProps } from './SidebarConversations'
import { SidebarFooter, type SidebarFooterProps } from './SidebarFooter'
import { SidebarIdeas, type SidebarIdeasProps } from './SidebarIdeas'
import { SidebarProjects, type SidebarProjectsProps } from './SidebarProjects'
import { SidebarSplit } from './SidebarSplit'
import { useWorkbenchCommands } from '../workbench/useWorkbenchCommands'

interface SidebarProps
  extends SidebarConversationsProps, SidebarProjectsProps, SidebarIdeasProps, SidebarFooterProps {
  newProjectSelected: boolean
  onNewProject: () => void
}

interface SidebarSearchProps {
  newProjectSelected: boolean
  onNewProject: () => void
  onSearch: () => void
}

function SidebarSearch({
  newProjectSelected,
  onNewProject,
  onSearch
}: SidebarSearchProps): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      <TextInput
        aria-label="Search"
        aria-keyshortcuts={isMac ? 'Meta+P' : 'Control+P'}
        className="min-w-0 flex-1"
        classNames={{ input: '!border-foreground-secondary/40 !bg-background !text-foreground' }}
        leftSection={<MagnifyingGlassIcon aria-hidden size={14} />}
        onClick={onSearch}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onSearch()
          }
        }}
        placeholder="Search"
        radius="xl"
        readOnly
        size="xs"
      />
      <IconButton
        label="Create project"
        icon={<PlusIcon aria-hidden size={16} />}
        aria-pressed={newProjectSelected}
        onClick={onNewProject}
      />
    </Group>
  )
}

function useSearchShortcut(triggerSearch: () => void): void {
  useWorkbenchCommands([{ id: 'go.search', run: triggerSearch }])
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent): void => {
      if (
        event.key.toLowerCase() === 'p' &&
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey
      ) {
        event.preventDefault()
        triggerSearch()
      }
    }
    window.addEventListener('keydown', onShortcut, true)
    return () => window.removeEventListener('keydown', onShortcut, true)
  }, [triggerSearch])
}

function useSidebarSearch(): {
  mode: SearchModeId
  opened: boolean
  openCount: number
  open: () => void
  close: (restoreFocus?: boolean) => void
} {
  const [searchState, setSearchState] = useState<{
    mode: SearchModeId
    opened: boolean
    openCount: number
  }>({ mode: 'records', opened: false, openCount: 0 })
  const openedRef = useRef(false)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const openInMode = useCallback((mode: SearchModeId = 'records') => {
    if (!openedRef.current && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement
    }
    openedRef.current = true
    setSearchState((current) => ({ mode, opened: true, openCount: current.openCount + 1 }))
  }, [])
  useEffect(() => registerSearchOpener(openInMode), [openInMode])
  const open = useCallback(() => openSearch('records'), [])
  useSearchShortcut(open)
  const close = useCallback((restoreFocus = true) => {
    openedRef.current = false
    setSearchState((current) => ({ ...current, opened: false }))
    const target = previousFocusRef.current
    previousFocusRef.current = null
    if (restoreFocus && target?.isConnected) {
      window.setTimeout(() => {
        if (target.isConnected) target.focus({ preventScroll: true })
      }, 10)
    }
  }, [])
  return { ...searchState, open, close }
}

/** Moves focus between sidebar rows with the arrow keys. */
function moveRowFocus(event: React.KeyboardEvent<HTMLElement>): void {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-sidebar-row]')]
  const index = rows.indexOf(document.activeElement as HTMLButtonElement)
  if (index < 0) return
  event.preventDefault()
  const next = index + (event.key === 'ArrowDown' ? 1 : -1)
  rows[Math.max(0, Math.min(rows.length - 1, next))].focus()
}

export function Sidebar(props: SidebarProps): React.JSX.Element {
  const { reply, request } = useSettings()
  const [ideasSplit, setIdeasSplit] = useSavedState('sidebar-ideas-split', savedNumber, 67)
  const search = useSidebarSearch()
  return (
    <aside
      aria-label="Main navigation"
      className="flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background-secondary p-2"
      style={{ gridRow: '1 / -1' }}
      onKeyDown={moveRowFocus}
    >
      <img
        alt="Cubit"
        className="mx-auto mt-2 mb-4 h-6 w-auto shrink-0 object-contain"
        src={banner}
      />
      <SidebarSearch {...props} onSearch={search.open} />
      <SidebarSplit
        className="mt-2"
        label="Resize Projects and Ideas"
        value={ideasSplit}
        onChange={setIdeasSplit}
      >
        <SidebarSplit
          label="Resize Conversations and Projects"
          value={reply.settings['sidebar.split']}
          onChange={(value) => void request({ action: 'patch', patch: { 'sidebar.split': value } })}
        >
          <SidebarConversations {...props} />
          <SidebarProjects {...props} />
        </SidebarSplit>
        <SidebarIdeas {...props} />
      </SidebarSplit>
      <SidebarFooter {...props} />
      <SearchModal
        {...props}
        mode={search.mode}
        openCount={search.openCount}
        onClose={search.close}
        opened={search.opened}
      />
    </aside>
  )
}
