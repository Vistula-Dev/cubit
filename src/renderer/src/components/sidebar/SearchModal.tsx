import { IconButton } from '../IconButton'
import { Badge, Group, Modal, Stack, Text, TextInput } from '@mantine/core'
import {
  ChatCircleTextIcon,
  FoldersIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  SparkleIcon,
  SquaresFourIcon
} from '@phosphor-icons/react'
import { useDeferredValue, useEffect, useRef, useState } from 'react'
import type { ConversationSummary } from '../../../../shared/conversations'
import type { Project } from '../../../../shared/projects'
import { useSettings } from '../workbench/useSettings'
import type { WorkItem } from '../../models/WorkItem'
import {
  collectSearchResults,
  matchSearchContent,
  type SearchFragment
} from '../../../../shared/search'

type SearchKind = 'Project' | 'Work Item' | 'Conversation'
type SearchScope = 'All' | SearchKind
interface SearchResult {
  id: string
  name: string
  kind: SearchKind
  snippet?: SearchFragment[]
  earlierAttempt?: boolean
  archived?: boolean
  open: (permanent?: boolean) => void
}
interface SearchCandidate extends SearchResult {
  contents: string[]
}
interface SearchModalProps {
  conversations: ConversationSummary[]
  projects: Project[]
  workItems: WorkItem[]
  opened: boolean
  onClose: () => void
  onOpenConversation: (item: ConversationSummary, permanent?: boolean) => void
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

function ResultBadge({ children }: { children: string }): React.JSX.Element {
  return (
    <Badge className="shrink-0 !bg-foreground-secondary/20 !text-foreground !normal-case" size="xs">
      {children}
    </Badge>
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
        {result.archived && <ResultBadge>Archived</ResultBadge>}
        {result.earlierAttempt && <ResultBadge>Earlier attempt</ResultBadge>}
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

type ConversationMatches = Map<string, { snippet?: SearchFragment[]; earlierAttempt?: boolean }>

function getResults(
  props: SearchModalProps,
  query: string,
  scope: SearchScope,
  fuzzy: boolean,
  matches: ConversationMatches
): { results: SearchResult[]; truncated: boolean } {
  // Each kind has its own limit, so many Work Items cannot hide a matching Conversation.
  const candidates: SearchCandidate[][] = [
    props.projects.map((item) => ({
      id: item.id,
      name: item.name,
      kind: 'Project' as const,
      contents: [item.description],
      open: (permanent?: boolean) => props.onOpenProject(item, permanent)
    })),
    props.workItems.map((item) => ({
      id: item.id,
      name: item.name,
      kind: 'Work Item' as const,
      contents: [item.description],
      open: (permanent?: boolean) => props.onOpenWorkItem(item, permanent)
    })),
    props.conversations.map((item) => ({
      id: item.id,
      name: item.title,
      kind: 'Conversation' as const,
      archived: Boolean(item.archivedAt),
      contents: [],
      open: (permanent?: boolean) => props.onOpenConversation(item, permanent)
    }))
  ]
  const collected = candidates.map((items) =>
    collectSearchResults(items, ({ contents, ...candidate }): SearchResult | null => {
      if (scope !== 'All' && candidate.kind !== scope) return null
      const match =
        candidate.kind === 'Conversation'
          ? matches.get(candidate.id)
          : matchSearchContent(candidate.name, contents, query, fuzzy)
      return match ? { ...candidate, ...match } : null
    })
  )
  return {
    results: collected.flatMap(({ results }) => results),
    truncated: collected.some(({ truncated }) => truncated)
  }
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
      <IconButton
        label="Fuzzy search"
        icon={<SparkleIcon aria-hidden size={18} />}
        aria-pressed={fuzzy}
        onClick={() => onFuzzyChange(!fuzzy)}
      />
      <SearchScopeSelector scope={scope} onChange={onScopeChange} />
    </Group>
  )
}

function SearchResults({
  results,
  truncated,
  empty,
  onOpen
}: {
  results: SearchResult[]
  truncated: boolean
  /** Whether the search finished without a match. */
  empty: boolean
  onOpen: (result: SearchResult, permanent: boolean) => void
}): React.JSX.Element {
  return (
    <Stack gap={2} mt="sm">
      {results.map((result) => (
        <SearchResultRow key={`${result.kind}:${result.id}`} result={result} onOpen={onOpen} />
      ))}
      {truncated && (
        <Text size="sm">Only the first matches are shown. Refine the search to see others.</Text>
      )}
      {empty && <Text size="sm">No results</Text>}
    </Stack>
  )
}

interface SearchMatchingState {
  opened: boolean
  override: boolean | null
}

/** Keeps the previous matches while a new query is pending, so rows do not move at each key. */
function useConversationMatches(
  query: string,
  fuzzy: boolean
): { matches: ConversationMatches; pending: boolean } {
  const [result, setResult] = useState<{
    query: string
    fuzzy: boolean
    matches: ConversationMatches
  } | null>(null)
  const searching = Boolean(query.trim())
  if (!searching && result) setResult(null)
  useEffect(() => {
    let current = true
    if (!searching) return
    const timer = setTimeout(() => {
      void window.api.conversations
        .request({ action: 'search', query, fuzzy })
        .then((reply) => {
          if (current)
            setResult({
              query,
              fuzzy,
              matches: new Map(
                reply.ok
                  ? reply.matches.map(({ id, snippet, earlierAttempt }) => [
                      id,
                      { snippet, earlierAttempt }
                    ])
                  : []
              )
            })
        })
        .catch(() => current && setResult({ query, fuzzy, matches: new Map() }))
    }, 100)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [query, fuzzy, searching])
  return {
    matches: result?.matches ?? new Map(),
    pending: searching && (result?.query !== query || result.fuzzy !== fuzzy)
  }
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
  const fuzzy = matching.override ?? reply.settings['search.fuzzy']
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('All')
  const deferredQuery = useDeferredValue(query)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(closeTimer.current), [])
  const { matches, pending } = useConversationMatches(
    props.opened && (scope === 'All' || scope === 'Conversation') ? deferredQuery : '',
    fuzzy
  )
  const { results, truncated } = props.opened
    ? getResults(props, deferredQuery, scope, fuzzy, matches)
    : { results: [], truncated: false }
  const open = (result: SearchResult, permanent: boolean): void => {
    clearTimeout(closeTimer.current)
    result.open(permanent)
    if (permanent) props.onClose()
    else closeTimer.current = setTimeout(props.onClose, 350)
  }
  return (
    <Modal.Root onClose={props.onClose} opened={props.opened} size="lg">
      <Modal.Overlay />
      <Modal.Content aria-hidden={!props.opened || undefined} aria-label="Search">
        <Modal.Body>
          <SearchControls
            fuzzy={fuzzy}
            onFuzzyChange={(fuzzy) => setMatching({ opened: props.opened, override: fuzzy })}
            query={query}
            scope={scope}
            onQueryChange={setQuery}
            onScopeChange={setScope}
          />
          <SearchResults
            results={results}
            truncated={truncated}
            empty={props.opened && !pending && Boolean(deferredQuery.trim()) && !results.length}
            onOpen={open}
          />
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  )
}
