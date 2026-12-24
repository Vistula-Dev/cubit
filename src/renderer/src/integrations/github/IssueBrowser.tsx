import { IconButton } from '../../components/IconButton'
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput
} from '@mantine/core'
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  DownloadSimpleIcon,
  MagnifyingGlassIcon
} from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import type { LinkPreview } from '../../../../shared/integrations/taskSources/publication'
import {
  parseIssueReference,
  type IssuePage,
  type IssueBrowserRequest
} from '../../../../shared/integrations/github/issues'
import { useTabActive } from '../../components/workbench/tabContext'
import { LinkReview } from '../taskSources/PublicationControls'
import { buttonClass, inputClasses, secondaryClass } from '../../components/controlClasses'
import {
  useTaskSourceControls,
  type TaskSourceControls
} from '../taskSources/useTaskSourceControls'

type BrowserFilters = Pick<IssueBrowserRequest, 'query' | 'state' | 'mine'>

function SearchFilters({
  state,
  setState,
  mine,
  setMine
}: {
  state: BrowserFilters['state']
  setState: (value: BrowserFilters['state']) => void
  mine: boolean
  setMine: (value: boolean) => void
}): React.JSX.Element {
  return (
    <>
      <Select
        label="Issue state"
        value={state}
        allowDeselect={false}
        data={['open', 'closed', 'all']}
        onChange={(value) => setState(value as BrowserFilters['state'])}
        classNames={inputClasses}
      />
      <Checkbox
        label="Assigned to me"
        checked={mine}
        onChange={(event) => setMine(event.currentTarget.checked)}
        classNames={{
          input: 'checked:!bg-foreground checked:!border-foreground',
          icon: '!text-background',
          label: '!text-foreground'
        }}
      />
    </>
  )
}

function BrowserSearch({
  busy,
  onSearch
}: {
  busy: boolean
  onSearch: (filters: BrowserFilters) => void
}): React.JSX.Element {
  const query = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<BrowserFilters['state']>('open')
  const [mine, setMine] = useState(false)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSearch({ query: query.current?.value.trim() ?? '', state, mine })
      }}
    >
      <Stack gap="xs">
        <TextInput label="Search Issues" ref={query} classNames={inputClasses} spellCheck={false} />
        <SearchFilters state={state} setState={setState} mine={mine} setMine={setMine} />
        <Button
          type="submit"
          className={buttonClass}
          disabled={busy}
          leftSection={<MagnifyingGlassIcon size={16} />}
        >
          Search
        </Button>
      </Stack>
    </form>
  )
}

function BrowserPagination({
  page,
  busy,
  onPage
}: {
  page: IssuePage
  busy: boolean
  onPage: (page: number) => void
}): React.JSX.Element {
  return (
    <Group justify="space-between">
      <ActionIcon
        aria-label="Previous Issue page"
        className={secondaryClass}
        disabled={busy || page.page === 1}
        onClick={() => onPage(page.page - 1)}
      >
        <ArrowLeftIcon size={16} />
      </ActionIcon>
      <Text size="sm">Page {page.page}</Text>
      <ActionIcon
        aria-label="Next Issue page"
        className={secondaryClass}
        disabled={busy || !page.hasNext}
        onClick={() => onPage(page.page + 1)}
      >
        <ArrowRightIcon size={16} />
      </ActionIcon>
    </Group>
  )
}

function BrowserIssueRow({
  issue,
  busy,
  onSelect
}: {
  issue: IssuePage['issues'][number]
  busy: boolean
  onSelect: (id: string) => void
}): React.JSX.Element {
  return (
    <Group wrap="nowrap" justify="space-between">
      <Text size="sm">
        #{issue.number} · {issue.title} · {issue.state}
        {issue.imported && ' · Imported'}
      </Text>
      <IconButton
        label={
          issue.imported
            ? `Issue #${issue.number} is already imported`
            : `Preview Issue #${issue.number}`
        }
        icon={<DownloadSimpleIcon size={16} />}
        className={secondaryClass}
        disabled={busy || issue.imported}
        onClick={() => onSelect(issue.id)}
      />
    </Group>
  )
}

function BrowserResults({
  page,
  busy,
  onSelect,
  onPage
}: {
  page: IssuePage
  busy: boolean
  onSelect: (id: string) => void
  onPage: (page: number) => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      {!page.issues.length && <Text size="sm">No matching Issues.</Text>}
      {page.issues.map((issue) => (
        <BrowserIssueRow key={issue.id} issue={issue} busy={busy} onSelect={onSelect} />
      ))}
      <BrowserPagination page={page} busy={busy} onPage={onPage} />
    </Stack>
  )
}

function IssueReferenceInput({
  busy,
  onPreview
}: {
  busy: boolean
  onPreview: (value: string) => void
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onPreview(input.current?.value ?? '')
      }}
    >
      <Group align="end">
        <TextInput
          label="Issue number or URL"
          ref={input}
          classNames={inputClasses}
          spellCheck={false}
          required
        />
        <Button type="submit" className={buttonClass} disabled={busy}>
          Preview
        </Button>
      </Group>
    </form>
  )
}

interface IssueBrowserProps {
  projectId: string
  workItemId?: string
  onClose: () => void
}
interface BrowserResponse {
  key: string
  result: IssuePage | null
  error: string | null
}
interface BrowserSession {
  controls: TaskSourceControls
  lists: { id: string; name: string }[]
  selected: { id: string; name: string } | undefined
  result: IssuePage | null
  preview: LinkPreview | null
  busy: boolean
  error: string | null
  selectRepository: (id: string | null) => void
  search: (filters: BrowserFilters) => void
  selectPage: (page: number) => void
  loadPreview: (id: string) => void
  previewReference: (value: string) => void
}

function useIssueBrowserSession({ projectId, workItemId }: IssueBrowserProps): BrowserSession {
  const controls = useTaskSourceControls()
  const lists = controls.snapshot?.projects.find(({ id }) => id === projectId)?.binding?.lists ?? []
  const [repositoryId, setRepositoryId] = useState<string | null>(null)
  const selected = lists.find(({ id }) => id === (repositoryId ?? lists[0]?.id))
  const selectedId = selected?.id
  const [filters, setFilters] = useState<BrowserFilters>({ query: '', state: 'open', mine: false })
  const [page, setPage] = useState(1)
  const [response, setResponse] = useState<BrowserResponse | null>(null)
  const [preview, setPreview] = useState<LinkPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = JSON.stringify([projectId, selectedId, filters, page])
  useEffect(() => {
    if (!selectedId) return
    let active = true
    void window.api.integrations.githubIssues
      .request({ action: 'browse', projectId, repositoryId: selectedId, ...filters, page })
      .then((reply) => {
        if (!active) return
        setResponse(
          reply.ok
            ? { key, result: reply.browser, error: null }
            : { key, result: null, error: reply.error }
        )
      })
      .catch(() => {
        if (active)
          setResponse({
            key,
            result: null,
            error: 'Issue browser unavailable. Retry after checking GitHub CLI sign-in.'
          })
      })
    return () => {
      active = false
    }
  }, [projectId, selectedId, filters, page, key])
  const loadPreview = async (id: string): Promise<void> => {
    setPreview(null)
    setError(null)
    const reply = await controls.run({ action: 'previewLink', projectId, workItemId, taskId: id })
    if (reply.ok) setPreview(reply.linkPreview)
  }
  return {
    controls,
    lists,
    selected,
    preview,
    busy: Boolean(selectedId && response?.key !== key) || controls.busy,
    result: response?.key === key ? response.result : null,
    error: error ?? controls.error ?? (response?.key === key ? response.error : null),
    selectRepository: (id) => {
      setRepositoryId(id)
      setPage(1)
      setPreview(null)
    },
    search: (next) => {
      setFilters(next)
      setPage(1)
      setPreview(null)
    },
    selectPage: (next) => {
      setPage(next)
      setPreview(null)
    },
    loadPreview: (id) => {
      void loadPreview(id)
    },
    previewReference: (value) => {
      if (!selected) return
      const id = parseIssueReference(value, selected.id, selected.name)
      if (id) void loadPreview(id)
      else setError('Enter a positive Issue number or a URL from the selected repository.')
    }
  }
}

function SelectedIssueContent({
  session,
  onClose
}: {
  session: BrowserSession
  onClose: () => void
}): React.JSX.Element {
  return (
    <>
      <IssueReferenceInput busy={session.busy} onPreview={session.previewReference} />
      <BrowserSearch busy={session.busy} onSearch={session.search} />
      {session.busy && <Text role="status">Loading Issues...</Text>}
      {session.result && (
        <BrowserResults
          page={session.result}
          busy={session.busy}
          onSelect={session.loadPreview}
          onPage={session.selectPage}
        />
      )}
      {session.preview && (
        <LinkReview
          key={`${session.preview.taskId}:${session.preview.workItemId}`}
          preview={session.preview}
          controls={session.controls}
          onClose={onClose}
        />
      )}
    </>
  )
}

function IssueBrowserContent(props: IssueBrowserProps): React.JSX.Element {
  const session = useIssueBrowserSession(props)
  return (
    <Stack gap="sm">
      <Select
        label="Issue repository"
        classNames={inputClasses}
        data={session.lists.map(({ id, name }) => ({ value: id, label: name }))}
        value={session.selected?.id ?? null}
        disabled={session.busy}
        onChange={session.selectRepository}
      />
      {session.selected ? (
        <SelectedIssueContent session={session} onClose={props.onClose} />
      ) : (
        <Text>Connect an Issue repository in Project settings first.</Text>
      )}
      {session.error && <Text role="alert">{session.error}</Text>}
    </Stack>
  )
}

export function IssueBrowserModal({
  projectId,
  workItemId,
  opened,
  onClose
}: IssueBrowserProps & { opened: boolean }): React.JSX.Element {
  const active = useTabActive()
  return (
    <Modal
      opened={opened && active}
      onClose={onClose}
      title={workItemId ? 'Link GitHub Issue' : 'Import GitHub Issue'}
      size="lg"
      centered
    >
      {opened && (
        <IssueBrowserContent projectId={projectId} workItemId={workItemId} onClose={onClose} />
      )}
    </Modal>
  )
}

export function IssueBrowser({
  projectId,
  workItemId
}: {
  projectId: string
  workItemId?: string
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button
        className={secondaryClass}
        onClick={() => setOpened(true)}
        leftSection={<MagnifyingGlassIcon size={16} />}
      >
        {workItemId ? 'Link GitHub Issue' : 'Browse and import Issues'}
      </Button>
      <IssueBrowserModal
        projectId={projectId}
        workItemId={workItemId}
        opened={opened}
        onClose={() => setOpened(false)}
      />
    </>
  )
}

export function IssueBoardRefresh({ projectId }: { projectId: string }): React.JSX.Element | null {
  const controls = useTaskSourceControls()
  if (!controls.snapshot?.projects.find(({ id }) => id === projectId)?.binding) return null
  return (
    <Group>
      <Button
        className={secondaryClass}
        disabled={controls.busy}
        onClick={() => void controls.run({ action: 'refresh', projectId })}
        leftSection={<ArrowClockwiseIcon size={16} />}
      >
        GitHub Issues
      </Button>
      {controls.error && <Text role="alert">{controls.error}</Text>}
    </Group>
  )
}
