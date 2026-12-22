import { ActionIcon, Group, Modal, Stack, Text, TextInput, Tooltip } from '@mantine/core'
import {
  ChatCircleTextIcon,
  FoldersIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  SparkleIcon,
  SquaresFourIcon
} from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { defaultSettings } from '../../../../shared/settings'
import type { Conversation } from '../../../../shared/conversations'
import type { Project } from '../../../../shared/projects'
import { useSettings } from '../settings/useSettings'
import type { WorkItem } from '../../models/WorkItem'
import { matchSearchContent, type SearchFragment } from './search'

type SearchKind = 'Project' | 'Work Item' | 'Conversation'
type SearchScope = 'All' | SearchKind
interface SearchResult {
  id: string
  name: string
  kind: SearchKind
  snippet?: SearchFragment[]
  open: (permanent?: boolean) => void
}
interface SearchModalProps {
  conversations: Conversation[]
  projects: Project[]
  workItems: WorkItem[]
  opened: boolean
  onClose: () => void
  onOpenConversation: (item: Conversation, permanent?: boolean) => void
  onOpenProject: (item: Project, permanent?: boolean) => void
  onOpenWorkItem: (item: WorkItem, permanent?: boolean) => void
}
const scopeIcons = {
  All: SquaresFourIcon,
  Project: FoldersIcon,
  'Work Item': ListChecksIcon,
  Conversation: ChatCircleTextIcon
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
          <Tooltip
            key={value}
            label={value === 'All' ? 'Search all types' : `Search ${value.toLowerCase()}s`}
          >
            <ActionIcon
              aria-label={value === 'All' ? 'Search all types' : `Search ${value.toLowerCase()}s`}
              aria-pressed={scope === value}
              className="sidebar-button"
              variant="subtle"
              onClick={() => onChange(value)}
            >
              <Icon aria-hidden size={18} />
            </ActionIcon>
          </Tooltip>
        )
      })}
    </Group>
  )
}

function SearchResultRow({
  result,
  onOpen
}: {
  result: SearchResult
  onOpen: (result: SearchResult, permanent: boolean) => void
}): React.JSX.Element {
  const Icon = scopeIcons[result.kind]
  return (
    <button
      type="button"
      className="flex w-full flex-col gap-1 rounded-sm px-2 py-2 text-left text-foreground hover:bg-foreground-secondary/20 focus-visible:bg-foreground-secondary/20"
      onClick={() => onOpen(result, false)}
      onDoubleClick={() => onOpen(result, true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          if (!event.repeat) onOpen(result, event.key === 'Enter')
        }
      }}
    >
      <span className="flex items-center gap-2">
        <Icon aria-label={result.kind} className="shrink-0" size={16} />
        <span className="min-w-0 truncate">{result.name}</span>
      </span>
      {result.snippet && (
        <span className="whitespace-pre-wrap break-words pl-6 text-xs text-foreground-secondary">
          {result.snippet.map((fragment, index) =>
            fragment.highlighted ? (
              <mark key={index} className="bg-foreground-secondary/30 text-foreground">
                {fragment.text}
              </mark>
            ) : (
              <span key={index}>{fragment.text}</span>
            )
          )}
        </span>
      )}
    </button>
  )
}

function getResults(
  props: SearchModalProps,
  query: string,
  scope: SearchScope,
  fuzzy: boolean
): SearchResult[] {
  const candidates = [
    ...props.projects.map((item) => ({
      id: item.id,
      name: item.name,
      kind: 'Project' as const,
      contents: [item.description],
      open: (permanent?: boolean) => props.onOpenProject(item, permanent)
    })),
    ...props.workItems.map((item) => ({
      id: item.id,
      name: item.name,
      kind: 'Work Item' as const,
      contents: [item.description],
      open: (permanent?: boolean) => props.onOpenWorkItem(item, permanent)
    })),
    ...props.conversations.map((item) => ({
      id: item.id,
      name: item.title,
      kind: 'Conversation' as const,
      contents: item.turns.flatMap(({ messages }) => messages.map(({ content }) => content)),
      open: (permanent?: boolean) => props.onOpenConversation(item, permanent)
    }))
  ]
  return candidates.flatMap(({ contents, ...candidate }) => {
    if (scope !== 'All' && candidate.kind !== scope) return []
    const match = matchSearchContent(candidate.name, contents, query, fuzzy)
    return match ? [{ ...candidate, ...match }] : []
  })
}

function SearchControls({
  query,
  scope,
  onQueryChange,
  fuzzy,
  onFuzzyChange,
  onScopeChange
}: {
  query: string
  fuzzy: boolean
  onFuzzyChange: (fuzzy: boolean) => void
  scope: SearchScope
  onQueryChange: (query: string) => void
  onScopeChange: (scope: SearchScope) => void
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      <TextInput
        aria-label="Search projects, work items, and conversations"
        className="min-w-0 flex-1"
        classNames={{ input: '!text-foreground placeholder:!text-foreground-secondary' }}
        data-autofocus
        leftSection={<MagnifyingGlassIcon aria-hidden size={16} />}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        placeholder="Search projects, work items, and conversations"
        value={query}
      />
      <Tooltip label="Fuzzy search">
        <ActionIcon
          aria-label="Fuzzy search"
          aria-pressed={fuzzy}
          className="sidebar-button"
          variant="subtle"
          onClick={() => onFuzzyChange(!fuzzy)}
        >
          <SparkleIcon aria-hidden size={18} />
        </ActionIcon>
      </Tooltip>
      <SearchScopeSelector scope={scope} onChange={onScopeChange} />
    </Group>
  )
}

function SearchResults({
  results,
  query,
  onOpen
}: {
  results: SearchResult[]
  query: string
  onOpen: (result: SearchResult, permanent: boolean) => void
}): React.JSX.Element {
  return (
    <Stack gap={2} mt="sm">
      {results.map((result) => (
        <SearchResultRow key={`${result.kind}:${result.id}`} result={result} onOpen={onOpen} />
      ))}
      {query.trim() && !results.length && <Text size="sm">No results</Text>}
    </Stack>
  )
}

interface SearchMatchingState {
  opened: boolean
  override: boolean | null
}

export function SearchModal(props: SearchModalProps): React.JSX.Element {
  const { reply } = useSettings()
  const [matching, setMatching] = useState<SearchMatchingState>({
    opened: props.opened,
    override: null
  })
  if (matching.opened !== props.opened) {
    setMatching({ opened: props.opened, override: null })
  }
  const fuzzy =
    matching.override ?? reply.settings['search.fuzzy'] ?? defaultSettings['search.fuzzy']
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('All')
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(closeTimer.current), [])
  const results = getResults(props, query, scope, fuzzy)
  const open = (result: SearchResult, permanent: boolean): void => {
    clearTimeout(closeTimer.current)
    result.open(permanent)
    if (permanent) props.onClose()
    else closeTimer.current = setTimeout(props.onClose, 350)
  }
  return (
    <Modal.Root onClose={props.onClose} opened={props.opened} size="lg">
      <Modal.Overlay />
      <Modal.Content aria-label="Search">
        <Modal.Body>
          <SearchControls
            fuzzy={fuzzy}
            onFuzzyChange={(fuzzy) => setMatching({ opened: props.opened, override: fuzzy })}
            query={query}
            scope={scope}
            onQueryChange={setQuery}
            onScopeChange={setScope}
          />
          <SearchResults results={results} query={query} onOpen={open} />
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  )
}
