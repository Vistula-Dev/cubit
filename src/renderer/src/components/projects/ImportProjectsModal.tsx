import { Button, Checkbox, Modal, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { HistoryResult } from '../../../../shared/historyImport'
import type { ProjectsState } from './useProjects'
import { buttonClass, secondaryClass } from '../controlClasses'
import { getProjectColorSwatches } from './getProjectColorSwatches'

interface Props {
  projects: ProjectsState
  onClose: () => void
  onChoose: (folder: string) => void
}

export function ImportButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <Button className={secondaryClass} onClick={onClick}>
      Import projects
    </Button>
  )
}

function useHistory(): { result: HistoryResult | undefined; processed: number; error: string } {
  const [result, setResult] = useState<HistoryResult>()
  const [processed, setProcessed] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    const unsubscribe = window.api.history.onProgress(setProcessed)
    void window.api.history
      .scan()
      .then((data) => {
        if (active) setResult(data)
      })
      .catch(() => {
        if (active) setError('Could not read local history.')
      })
    return () => {
      active = false
      unsubscribe()
      void window.api.history.cancel()
    }
  }, [])
  return { result, processed, error }
}

type Repository = HistoryResult['repositories'][number]
function Candidate({
  repo,
  existing,
  checked,
  disabled,
  toggle
}: {
  repo: Repository
  existing: boolean
  checked: boolean
  disabled: boolean
  toggle: () => void
}): React.JSX.Element {
  return (
    <Checkbox
      classNames={{
        input: '!bg-background-secondary !border-foreground-secondary',
        icon: '!text-foreground',
        label: '!text-foreground',
        description: '!text-foreground-secondary break-all'
      }}
      checked={checked && !existing}
      disabled={existing || disabled}
      onChange={toggle}
      label={repo.name}
      description={
        <>
          {repo.folder}
          <br />
          {repo.tools.join(', ')} · {repo.count}{' '}
          {repo.count === 1 ? 'conversation' : 'conversations'} ·{' '}
          {new Date(repo.lastUsed).toLocaleString()}
          {existing && <strong className="block text-foreground">Already in Cubit</strong>}
        </>
      }
    />
  )
}

interface ImportActions {
  busy: boolean
  errors: string[]
  existing: Set<string>
  submit: (selected: Repository[]) => Promise<void>
  choose: () => Promise<void>
}
function useImport({ projects, onClose, onChoose }: Props): ImportActions {
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const existing = new Set(projects.projects.map((p) => p.repositoryLocation))
  async function submit(selected: Repository[]): Promise<void> {
    setBusy(true)
    const failures: string[] = []
    for (const { folder, name } of selected) {
      const error = await projects.createProject({
        action: 'create',
        name,
        description: '',
        color: getProjectColorSwatches()[0],
        repositoryLocation: folder
      })
      if (error) failures.push(folder + ' — ' + error)
    }
    setBusy(false)
    setErrors(failures)
    if (!failures.length) onClose()
  }
  async function choose(): Promise<void> {
    try {
      const folder = await window.api.projects.selectRepository()
      if (folder) onChoose(folder)
    } catch {
      setErrors(['Could not open the folder picker.'])
    }
  }
  return { busy, errors, existing, submit, choose }
}

function EmptyHistory({ choose }: { choose: () => Promise<void> }): React.JSX.Element {
  return (
    <>
      <Text>No recent projects found.</Text>
      <Button className={buttonClass} onClick={choose}>
        Choose folder
      </Button>
    </>
  )
}

function Results({
  result,
  actions
}: {
  result: HistoryResult
  actions: ImportActions
}): React.JSX.Element {
  const [selection, setSelection] = useState<string[]>([])
  function toggle(folder: string): void {
    setSelection((prev) =>
      prev.includes(folder) ? prev.filter((item) => item !== folder) : [...prev, folder]
    )
  }
  const { existing, busy, submit, choose } = actions
  const selected = result.repositories.filter(
    (r) => selection.includes(r.folder) && !existing.has(r.folder)
  )
  return (
    <>
      <Text size="sm">
        {result.invalid} missing or non-Git folders · {result.skipped} skipped files
      </Text>
      {result.repositories.length === 0 ? (
        <EmptyHistory choose={choose} />
      ) : (
        <>
          {result.repositories.map((repo) => (
            <Candidate
              key={repo.folder}
              repo={repo}
              existing={existing.has(repo.folder)}
              disabled={busy}
              checked={selection.includes(repo.folder)}
              toggle={() => toggle(repo.folder)}
            />
          ))}
          <Button
            className={buttonClass}
            loading={busy}
            disabled={!selected.length}
            onClick={() => submit(selected)}
          >
            Import
          </Button>
        </>
      )}
    </>
  )
}

export function ImportProjectsModal(props: Props): React.JSX.Element {
  const { result, processed, error } = useHistory()
  const actions = useImport(props)
  return (
    <Modal
      opened
      centered
      title="Import projects"
      onClose={() => {
        if (!actions.busy) props.onClose()
      }}
      withCloseButton={!actions.busy}
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: 'sidebar-button'
      }}
    >
      <Stack>
        {error ? (
          <Text role="alert">{error}</Text>
        ) : result ? (
          <Results result={result} actions={actions} />
        ) : (
          <Text role="status">Reading local history… {processed} files checked</Text>
        )}
        {actions.errors.map((message) => (
          <Text role="alert" key={message}>
            {message}
          </Text>
        ))}
        <Button className={secondaryClass} disabled={actions.busy} onClick={props.onClose}>
          Cancel
        </Button>
      </Stack>
    </Modal>
  )
}
