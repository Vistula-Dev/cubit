import { Group, Modal, TextInput } from '@mantine/core'
import {
  ChatCircleTextIcon,
  FoldersIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  SparkleIcon,
  SquaresFourIcon
} from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'
import type { ConversationSummary } from '../../../../shared/conversations'
import type { Idea } from '../../../../shared/ideas/ideas'
import type { Project } from '../../../../shared/projects'
import type { WorkItem } from '../../models/WorkItem'
import { IconButton } from '../IconButton'
import { useSettings } from '../workbench/useSettings'
import { recordSearchMode, useRecordSearchMode } from './search/recordSearchMode'
import {
  resolveSelectedKey,
  searchOptionId,
  stepSelectedKey,
  type SearchKeyHint,
  type SearchModeId,
  type SearchModeMetadata,
  type SearchResultItem,
  type SearchScope
} from './search/searchModes'
import { SearchResultList } from './search/SearchResultList'
import { useRecentItems } from './search/useRecentItems'

const scopeIcons = {
  All: SquaresFourIcon,
  Project: FoldersIcon,
  'Work Item': ListChecksIcon,
  Conversation: ChatCircleTextIcon
}

export interface SearchModalProps {
  mode: SearchModeId
  openCount: number
  conversations: ConversationSummary[]
  ideas: Idea[]
  projects: Project[]
  workItems: WorkItem[]
  opened: boolean
  onClose: (restoreFocus?: boolean) => void
  onOpenConversation: (item: ConversationSummary, permanent?: boolean) => void
  onOpenIdea: (item: Idea, permanent?: boolean) => void
  onOpenProject: (item: Project, permanent?: boolean) => void
  onOpenWorkItem: (item: WorkItem, permanent?: boolean) => void
}

function SearchScopeSelector({
  scope,
  onChange
}: {
  scope: SearchScope
  onChange: (scope: SearchScope) => void
}): React.JSX.Element {
  return (
    <Group gap={2} wrap="nowrap" role="group" aria-label="Search types">
      {(Object.keys(scopeIcons) as SearchScope[]).map((value) => {
        const Icon = scopeIcons[value]
        return (
          <IconButton
            label={value === 'All' ? 'Search all types' : `Search ${value.toLowerCase()}s`}
            icon={<Icon aria-hidden size={18} />}
            key={value}
            aria-pressed={scope === value}
            onClick={() => onChange(value)}
          />
        )
      })}
    </Group>
  )
}

interface SearchControlsProps {
  inputRef: React.RefObject<HTMLInputElement | null>
  metadata: SearchModeMetadata
  listboxId: string
  activeOptionId?: string
  query: string
  fuzzy: boolean
  scope: SearchScope
  onFuzzyChange: (fuzzy: boolean) => void
  onQueryChange: (query: string) => void
  onScopeChange: (scope: SearchScope) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
}

function SearchControls({
  inputRef,
  metadata,
  listboxId,
  activeOptionId,
  query,
  fuzzy,
  scope,
  onFuzzyChange,
  onQueryChange,
  onScopeChange,
  onKeyDown
}: SearchControlsProps): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      <TextInput
        ref={inputRef}
        aria-label={metadata.inputLabel}
        aria-controls={activeOptionId ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        className="min-w-0 flex-1"
        classNames={{ input: '!text-foreground placeholder:!text-foreground-secondary' }}
        data-autofocus
        leftSection={<MagnifyingGlassIcon aria-hidden size={16} />}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        placeholder={metadata.placeholder}
        value={query}
      />
      {metadata.showFuzzyToggle && (
        <IconButton
          label="Fuzzy search"
          icon={<SparkleIcon aria-hidden size={18} />}
          aria-pressed={fuzzy}
          onClick={() => onFuzzyChange(!fuzzy)}
        />
      )}
      {metadata.showScopeSelector && <SearchScopeSelector scope={scope} onChange={onScopeChange} />}
    </Group>
  )
}

function SearchFooter({ hint }: { hint: readonly SearchKeyHint[] }): React.JSX.Element {
  return (
    <Group
      gap="md"
      mt="sm"
      pt="xs"
      className="border-t border-foreground-secondary/20 text-xs text-foreground-secondary"
    >
      {hint.map(({ keys, label }) => (
        <span key={keys} className="inline-flex items-center gap-1.5">
          <kbd className="rounded-sm border border-foreground-secondary/30 bg-background-secondary px-1.5 py-0.5 font-sans text-[11px] text-foreground">
            {keys}
          </kbd>
          <span>{label}</span>
        </span>
      ))}
    </Group>
  )
}

interface SearchDialogBodyProps extends SearchModalProps {
  fuzzy: boolean
  onFuzzyChange: (fuzzy: boolean) => void
  onOpenResult: (result: SearchResultItem, permanent: boolean) => void
}

function SearchDialogBody(props: SearchDialogBodyProps): React.JSX.Element {
  const metadata = recordSearchMode
  const listboxId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [queryVersion, setQueryVersion] = useState(0)
  const [scope, setScope] = useState<SearchScope>('All')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const recentItems = useRecentItems()
  const output = useRecordSearchMode({
    opened: props.opened,
    query,
    requestVersion: props.openCount * 100_000 + queryVersion,
    scope,
    fuzzy: props.fuzzy,
    projects: props.projects,
    workItems: props.workItems,
    ideas: props.ideas,
    conversations: props.conversations,
    recentItems,
    onOpenProject: props.onOpenProject,
    onOpenWorkItem: props.onOpenWorkItem,
    onOpenIdea: props.onOpenIdea,
    onOpenConversation: props.onOpenConversation
  })
  const activeKey = resolveSelectedKey(output.results, selectedKey)
  const activeResult = activeKey
    ? output.results.find((result) => result.key === activeKey)
    : undefined
  useEffect(() => {
    if (props.opened) inputRef.current?.focus()
  }, [props.opened, props.openCount])
  const handleQueryKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setSelectedKey(stepSelectedKey(output.results, activeKey, event.key === 'ArrowDown' ? 1 : -1))
    } else if (event.key === 'Enter' && activeResult) {
      event.preventDefault()
      if (!event.repeat) props.onOpenResult(activeResult, true)
    }
  }
  const handleMoveFocus = (delta: -1 | 1): void => {
    const next = stepSelectedKey(output.results, activeKey, delta)
    setSelectedKey(next)
    if (next) document.getElementById(searchOptionId(next))?.focus()
  }
  return (
    <>
      <SearchControls
        inputRef={inputRef}
        metadata={metadata}
        listboxId={listboxId}
        activeOptionId={activeKey ? searchOptionId(activeKey) : undefined}
        fuzzy={props.fuzzy}
        onFuzzyChange={props.onFuzzyChange}
        query={query}
        scope={scope}
        onQueryChange={(next) => {
          setQuery(next)
          setQueryVersion((version) => version + 1)
          if (!next.trim()) setSelectedKey(null)
        }}
        onScopeChange={setScope}
        onKeyDown={handleQueryKeyDown}
      />
      <SearchResultList
        listboxId={listboxId}
        results={output.results}
        selectedKey={activeKey}
        sectionLabel={output.sectionLabel}
        truncated={output.truncated}
        pending={output.pending}
        pendingText={output.pendingText}
        error={output.error}
        empty={output.empty}
        emptyText={output.emptyText}
        onSelect={setSelectedKey}
        onOpen={props.onOpenResult}
        onMoveFocus={handleMoveFocus}
      />
      <SearchFooter hint={metadata.hint} />
    </>
  )
}

export function SearchModal(props: SearchModalProps): React.JSX.Element {
  const { reply, request } = useSettings()
  const fuzzy = reply.settings['search.fuzzy']
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(closeTimer.current), [])
  useEffect(() => {
    if (!props.opened) clearTimeout(closeTimer.current)
  }, [props.opened])
  const handleDismiss = (): void => {
    clearTimeout(closeTimer.current)
    props.onClose(true)
  }
  const handleOpenResult = (result: SearchResultItem, permanent: boolean): void => {
    clearTimeout(closeTimer.current)
    result.open(permanent)
    if (permanent) props.onClose(false)
    else closeTimer.current = setTimeout(() => props.onClose(false), 350)
  }
  return (
    <Modal.Root onClose={handleDismiss} opened={props.opened} returnFocus={false} size="lg">
      <Modal.Overlay />
      <Modal.Content aria-label="Search">
        <Modal.Body>
          <SearchDialogBody
            key={`${props.mode}:${props.openCount}`}
            {...props}
            fuzzy={fuzzy}
            onFuzzyChange={(next) =>
              void request({ action: 'patch', patch: { 'search.fuzzy': next } })
            }
            onOpenResult={handleOpenResult}
          />
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  )
}
