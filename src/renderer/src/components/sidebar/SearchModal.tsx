import { Group, Kbd, Modal, TextInput } from '@mantine/core'
import {
  ChatCircleTextIcon,
  FoldersIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  SparkleIcon,
  SquaresFourIcon
} from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'
import { IconButton } from '../IconButton'
import { useSettings } from '../workbench/useSettings'
import { recordSearchMode } from './search/recordSearchMode'
import type {
  SearchKeyHint,
  SearchModeDefinition,
  SearchModeId,
  SearchModeInput,
  SearchModeOutput,
  SearchRecordSource,
  SearchResultItem,
  SearchScope
} from './search/searchModes'
import { resolveSelectedKey, searchOptionId, stepSelectedKey } from './search/searchSelection'
import { SearchResultList } from './search/SearchResultList'
import { useRecentItems } from './search/useRecentItems'

const scopeIcons = {
  All: SquaresFourIcon,
  Project: FoldersIcon,
  'Work Item': ListChecksIcon,
  Conversation: ChatCircleTextIcon
}

const searchModeDefinitions: Record<SearchModeId, SearchModeDefinition> = {
  records: recordSearchMode
}

export interface SearchModalProps extends SearchRecordSource {
  mode: SearchModeId
  openCount: number
  opened: boolean
  onClose: (restoreFocus?: boolean) => void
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
  mode: SearchModeDefinition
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
  mode,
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
        aria-label={mode.inputLabel}
        aria-controls={activeOptionId ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        className="min-w-0 flex-1"
        classNames={{ input: '!text-foreground placeholder:!text-foreground-secondary' }}
        data-autofocus
        leftSection={<MagnifyingGlassIcon aria-hidden size={16} />}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        placeholder={mode.placeholder}
        value={query}
      />
      {mode.showFuzzyToggle && (
        <IconButton
          label="Fuzzy search"
          icon={<SparkleIcon aria-hidden size={18} />}
          aria-pressed={fuzzy}
          onClick={() => onFuzzyChange(!fuzzy)}
        />
      )}
      {mode.showScopeSelector && <SearchScopeSelector scope={scope} onChange={onScopeChange} />}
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
          <Kbd
            size="xs"
            className="!border-foreground-secondary/30 !bg-background-secondary !text-foreground"
          >
            {keys}
          </Kbd>
          <span>{label}</span>
        </span>
      ))}
    </Group>
  )
}

function useSearchModeOutput(mode: SearchModeId, input: SearchModeInput): SearchModeOutput {
  switch (mode) {
    case 'records':
      return searchModeDefinitions.records.useResults(input)
  }
}

function useStableSelection(
  results: SearchResultItem[],
  onOpenResult: (result: SearchResultItem, permanent: boolean) => void
): {
  activeKey: string | null
  setSelectedKey: (key: string | null) => void
  onQueryKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
  onMoveFocus: (delta: -1 | 1) => void
} {
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const activeKey = resolveSelectedKey(results, selectedKey)
  if (selectedKey !== activeKey) setSelectedKey(activeKey)
  const activeResult = activeKey ? results.find((result) => result.key === activeKey) : undefined
  const onQueryKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setSelectedKey(stepSelectedKey(results, activeKey, event.key === 'ArrowDown' ? 1 : -1))
    } else if (event.key === 'Enter' && activeResult) {
      event.preventDefault()
      if (!event.repeat) onOpenResult(activeResult, true)
    }
  }
  const onMoveFocus = (delta: -1 | 1): void => {
    const next = stepSelectedKey(results, activeKey, delta)
    setSelectedKey(next)
    if (next) document.getElementById(searchOptionId(next))?.focus()
  }
  return { activeKey, setSelectedKey, onQueryKeyDown, onMoveFocus }
}

interface SearchDialogBodyProps extends SearchModalProps {
  fuzzy: boolean
  onFuzzyChange: (fuzzy: boolean) => void
  onOpenResult: (result: SearchResultItem, permanent: boolean) => void
}

function SearchDialogBody(props: SearchDialogBodyProps): React.JSX.Element {
  const mode = searchModeDefinitions[props.mode]
  const listboxId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [queryVersion, setQueryVersion] = useState(0)
  const [scope, setScope] = useState<SearchScope>('All')
  const recentItems = useRecentItems()
  const output = useSearchModeOutput(props.mode, {
    ...props,
    query,
    requestVersion: queryVersion,
    scope,
    recentItems
  })
  const selection = useStableSelection(output.results, props.onOpenResult)
  useEffect(() => {
    if (props.opened) inputRef.current?.focus()
  }, [props.opened, props.openCount])
  return (
    <>
      <SearchControls
        inputRef={inputRef}
        mode={mode}
        listboxId={listboxId}
        activeOptionId={selection.activeKey ? searchOptionId(selection.activeKey) : undefined}
        fuzzy={props.fuzzy}
        onFuzzyChange={props.onFuzzyChange}
        query={query}
        scope={scope}
        onQueryChange={(next) => {
          setQuery(next)
          setQueryVersion((version) => version + 1)
          if (!next.trim()) selection.setSelectedKey(null)
        }}
        onScopeChange={setScope}
        onKeyDown={selection.onQueryKeyDown}
      />
      <SearchResultList
        listboxId={listboxId}
        results={output.results}
        selectedKey={selection.activeKey}
        sectionLabel={output.sectionLabel}
        truncated={output.truncated}
        pending={output.pending}
        pendingText={output.pendingText}
        error={output.error}
        empty={output.empty}
        emptyText={output.emptyText}
        onSelect={selection.setSelectedKey}
        onOpen={props.onOpenResult}
        onMoveFocus={selection.onMoveFocus}
      />
      <SearchFooter hint={mode.hint} />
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
      <Modal.Content aria-hidden={!props.opened || undefined} aria-label="Search">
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
