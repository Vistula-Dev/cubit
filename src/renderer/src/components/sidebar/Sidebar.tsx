import { savedNumber } from '../../utils/savedValues'
import { ActionIcon, Group, TextInput, Tooltip } from '@mantine/core'
import { MagnifyingGlassIcon, PlusIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import banner from '../../../../../resources/banner.png'
import { useSavedState } from '../../utils/useSavedState'
import { useSettings } from '../settings/useSettings'
import { SearchModal } from './SearchModal'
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
        aria-keyshortcuts={navigator.platform.startsWith('Mac') ? 'Meta+P' : 'Control+P'}
        className="min-w-0 flex-1"
        classNames={{ input: '!border-foreground-secondary/40 !bg-background !text-foreground' }}
        leftSection={<MagnifyingGlassIcon aria-hidden size={14} />}
        onClick={onSearch}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') onSearch()
        }}
        placeholder="Search"
        radius="xl"
        readOnly
        size="xs"
      />
      <Tooltip label="New Project">
        <ActionIcon
          aria-label="Create project"
          aria-pressed={newProjectSelected}
          className="sidebar-button shrink-0"
          onClick={onNewProject}
          variant="subtle"
        >
          <PlusIcon aria-hidden size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  )
}

function useSearchShortcut(openSearch: () => void): void {
  useWorkbenchCommands([{ id: 'go.search', run: openSearch }])
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent): void => {
      if (
        ['k', 'p'].includes(event.key.toLowerCase()) &&
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey
      ) {
        event.preventDefault()
        openSearch()
      }
    }
    window.addEventListener('keydown', onShortcut, true)
    return () => window.removeEventListener('keydown', onShortcut, true)
  }, [openSearch])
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
  const [searchOpen, setSearchOpen] = useState(false)
  const openSearch = useCallback(() => setSearchOpen(true), [])
  useSearchShortcut(openSearch)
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
      <SidebarSearch {...props} onSearch={openSearch} />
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
      <SearchModal {...props} onClose={() => setSearchOpen(false)} opened={searchOpen} />
    </aside>
  )
}
