import { Badge, Group, Stack, Text } from '@mantine/core'
import {
  ChatCircleTextIcon,
  FoldersIcon,
  LightbulbIcon,
  ListChecksIcon,
  WarningCircleIcon
} from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'
import type { SearchFragment } from '../../../../../shared/search'
import type { SearchResultIconKind, SearchResultItem } from './searchModes'
import { searchOptionId } from './searchSelection'

const resultIcons: Record<SearchResultIconKind, typeof FoldersIcon> = {
  Project: FoldersIcon,
  'Work Item': ListChecksIcon,
  Idea: LightbulbIcon,
  Conversation: ChatCircleTextIcon
}

function SearchResultSnippet({ snippet }: { snippet: SearchFragment[] }): React.JSX.Element {
  return (
    <span className="whitespace-pre-wrap break-words pl-6 text-xs text-foreground-secondary">
      {snippet.map((fragment, index) =>
        fragment.highlighted ? (
          <mark key={index} className="bg-foreground-secondary/30 text-foreground">
            {fragment.text}
          </mark>
        ) : (
          <span key={index}>{fragment.text}</span>
        )
      )}
    </span>
  )
}

function SearchResultLabel({ result }: { result: SearchResultItem }): React.JSX.Element {
  const Icon = resultIcons[result.iconKind]
  return (
    <span className="flex items-center gap-2">
      <Icon aria-label={result.iconLabel} className="shrink-0" size={16} />
      <span className="min-w-0 truncate">{result.name}</span>
      {result.archived && (
        <Badge
          className="shrink-0 !bg-foreground-secondary/20 !text-foreground !normal-case"
          size="xs"
        >
          Archived
        </Badge>
      )}
      {result.badge && (
        <Badge
          className="shrink-0 !bg-foreground-secondary/20 !text-foreground !normal-case"
          size="xs"
        >
          {result.badge}
        </Badge>
      )}
    </span>
  )
}

interface SearchResultRowProps {
  result: SearchResultItem
  selected: boolean
  onSelect: (key: string) => void
  onOpen: (result: SearchResultItem, permanent: boolean) => void
  onMoveFocus: (delta: -1 | 1) => void
}

function SearchResultRow({
  result,
  selected,
  onSelect,
  onOpen,
  onMoveFocus
}: SearchResultRowProps): React.JSX.Element {
  const buttonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (selected) buttonRef.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <button
      ref={buttonRef}
      id={searchOptionId(result.key)}
      type="button"
      role="option"
      aria-selected={selected}
      data-search-result={result.key}
      className={`flex w-full flex-col gap-1 rounded-sm px-2 py-2 text-left text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground-secondary ${
        selected ? 'bg-foreground-secondary/20' : 'hover:bg-foreground-secondary/10'
      }`}
      onFocus={() => onSelect(result.key)}
      onClick={() => {
        onSelect(result.key)
        onOpen(result, false)
      }}
      onDoubleClick={() => {
        onSelect(result.key)
        onOpen(result, true)
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          onMoveFocus(event.key === 'ArrowDown' ? 1 : -1)
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          if (!event.repeat) onOpen(result, event.key === 'Enter')
        }
      }}
    >
      <SearchResultLabel result={result} />
      {result.snippet && <SearchResultSnippet snippet={result.snippet} />}
    </button>
  )
}

interface SearchResultStatusProps {
  truncated: boolean
  pending: boolean
  pendingText?: string
  error: string | null
  empty: boolean
  emptyText: string
}

function SearchResultStatus({
  truncated,
  pending,
  pendingText,
  error,
  empty,
  emptyText
}: SearchResultStatusProps): React.JSX.Element {
  return (
    <>
      {pending && (
        <Text role="status" size="sm" px="xs" className="!text-foreground-secondary">
          {pendingText ?? 'Searching conversations…'}
        </Text>
      )}
      {error && (
        <Group gap="xs" px="xs" role="alert" wrap="nowrap">
          <WarningCircleIcon aria-hidden className="shrink-0 text-danger" size={16} />
          <Text size="sm">{error}</Text>
        </Group>
      )}
      {truncated && (
        <Text size="sm" px="xs" className="!text-foreground-secondary">
          Only the first matches are shown. Refine the search to see others.
        </Text>
      )}
      {empty && (
        <Text size="sm" px="xs" className="!text-foreground-secondary">
          {emptyText}
        </Text>
      )}
    </>
  )
}

export interface SearchResultListProps extends SearchResultStatusProps {
  listboxId: string
  results: SearchResultItem[]
  selectedKey: string | null
  sectionLabel?: string
  onSelect: (key: string) => void
  onOpen: (result: SearchResultItem, permanent: boolean) => void
  onMoveFocus: (delta: -1 | 1) => void
}

export function SearchResultList({
  listboxId,
  results,
  selectedKey,
  sectionLabel,
  onSelect,
  onOpen,
  onMoveFocus,
  ...status
}: SearchResultListProps): React.JSX.Element {
  return (
    <Stack gap={4} mt="sm">
      {sectionLabel && (
        <Text size="xs" px="xs" className="!text-foreground-secondary">
          {sectionLabel}
        </Text>
      )}
      {results.length > 0 && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={sectionLabel ?? 'Search results'}
          className="flex max-h-[55vh] flex-col gap-0.5 overflow-y-auto"
        >
          {results.map((result) => (
            <SearchResultRow
              key={result.key}
              result={result}
              selected={result.key === selectedKey}
              onSelect={onSelect}
              onOpen={onOpen}
              onMoveFocus={onMoveFocus}
            />
          ))}
        </div>
      )}
      <SearchResultStatus {...status} />
    </Stack>
  )
}
