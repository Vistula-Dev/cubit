import { Button, Group, Stack, Text } from '@mantine/core'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import type { TaskItem } from './metadataDraft'
import { useTaskSource } from './taskSourceContext'
import type { TaskSourceControls } from './useTaskSourceControls'
import type { TaskSourceEditor } from './useTaskSourceEditor'

interface Props {
  item: TaskItem
  controls: TaskSourceControls
  editor: TaskSourceEditor
  fields: RefObject<HTMLDivElement | null>
}

function DescriptionValue({ html }: { html: string }): React.JSX.Element {
  const [value, setValue] = useState('')
  useEffect(() => {
    let active = true
    void convertHtmlToMarkdown(html)
      .then((markdown) => {
        if (active) setValue(markdown.trim() || 'None')
      })
      .catch(() => {
        if (active) setValue(html)
      })
    return () => {
      active = false
    }
  }, [html])
  return <>{value}</>
}

function UploadButton({
  editor,
  controls,
  upload
}: Pick<Props, 'editor' | 'controls'> & { upload: () => void }): React.JSX.Element {
  const { site } = useTaskSource()
  const disabled = editor.uploading || controls.busy
  return (
    <Button size="xs" className={buttonClass} disabled={disabled} onClick={upload}>
      {editor.uploading ? 'Uploading to ' + site + '…' : 'Upload to ' + site}
    </Button>
  )
}
function DraftReview({
  item,
  controls,
  editor,
  upload
}: Props & { upload: () => void }): React.JSX.Element {
  const { site } = useTaskSource()
  const snapshot = controls.snapshot
  const list = snapshot?.projects
    .find((project) => project.id === item.projectId)
    ?.binding?.lists.find((list) => list.id === item.task.listId)
  const account = snapshot?.account
  const github = item.task.vendor === 'github'
  const reference = github ? '#' + item.task.id.split('_')[1] : 'CU-' + item.task.id
  return (
    <Stack
      component="section"
      aria-label={site + ' changes'}
      gap="xs"
      className="text-sm break-words"
    >
      <Text size="sm">
        {reference} · {item.name}
      </Text>
      <Text size="sm">
        {github ? 'Repository' : 'List'}: {list?.name ?? 'Unavailable'} · Account:{' '}
        {account?.id === item.task.accountId ? account.name : 'Disconnected'}
      </Text>
      {list && <Text size="sm">Visible to everyone with access to {list.name}</Text>}
      {editor.changes.map(({ label, oldValue, newValue }) => (
        <div key={label} className="whitespace-pre-wrap">
          <strong>{label}</strong>
          <div>
            Before: {label === 'Description' ? <DescriptionValue html={oldValue} /> : oldValue}
          </div>
          <div>
            After: {label === 'Description' ? <DescriptionValue html={newValue} /> : newValue}
          </div>
        </div>
      ))}
      <Group>
        <UploadButton editor={editor} controls={controls} upload={upload} />
      </Group>
    </Stack>
  )
}

function DraftActions({
  editor,
  controls,
  upload,
  discard,
  toggle,
  expanded
}: {
  editor: TaskSourceEditor
  controls: TaskSourceControls
  upload: () => void
  discard: () => void
  toggle: () => void
  expanded: boolean
}): React.JSX.Element {
  const { site } = useTaskSource()
  const disabled = editor.uploading || controls.busy
  return (
    <Group gap="xs">
      <Text size="sm" fw={600}>
        Draft for {site} · {editor.changes.map((change) => change.label).join(', ')}
      </Text>
      {!expanded && <UploadButton editor={editor} controls={controls} upload={upload} />}
      <Button size="xs" className={secondaryClass} aria-expanded={expanded} onClick={toggle}>
        {expanded ? 'Hide changes' : 'View changes'}
      </Button>
      <Button size="xs" className={secondaryClass} disabled={disabled} onClick={discard}>
        Discard
      </Button>
    </Group>
  )
}

interface DraftActionState {
  bar: RefObject<HTMLDivElement | null>
  message: string
  expanded: boolean
  setExpanded: (expanded: boolean) => void
  upload: () => Promise<void>
  restore: () => void
}

function useDraftActions({ editor, fields, controls }: Props): DraftActionState {
  const { site, statusLabel } = useTaskSource()
  const [expanded, setExpanded] = useState(false)
  const [message, setMessage] = useState('')
  const bar = useRef<HTMLDivElement>(null)
  const restorePending = useRef(false)
  const restore = (): void => {
    restorePending.current = true
  }
  useLayoutEffect(() => {
    if (!restorePending.current || editor.uploading || controls.busy) return
    restorePending.current = false

    if (document.activeElement !== document.body && !bar.current?.contains(document.activeElement))
      return
    const selectors: Record<string, string> = {
      name: 'textarea[aria-label="Name"]',
      description: '[contenteditable="true"]',
      status: `[aria-label="${statusLabel}"]`,
      assigneeIds: 'button[aria-label="Assignees"]',
      priority: 'input[aria-label="Priority"]',
      dueDate: 'input[type=date]',
      labels: 'input[aria-label="Issue labels"]'
    }
    const target = fields.current?.querySelector<HTMLElement>(selectors[editor.lastField.current])
    const fallback = fields.current?.querySelector<HTMLElement>(selectors.name)
    ;(target && !target.matches(':disabled') ? target : fallback)?.focus()
  })
  const upload = async (): Promise<void> => {
    setMessage('')
    const failure = await editor.upload()
    if (!failure) {
      setExpanded(false)
      setMessage('Uploaded to ' + site)
    }
    restore()
  }
  return { bar, message, expanded, setExpanded, upload, restore }
}
export function TaskDraftBar(props: Props): React.JSX.Element {
  const { editor, controls } = props
  const { bar, message, expanded, setExpanded, upload, restore } = useDraftActions(props)
  return (
    <>
      <span role="status" className="sr-only">
        {message}
      </span>
      {(editor.dirty || editor.uploading) && (
        <Stack ref={bar} gap="xs" className="rounded bg-background-secondary p-3 text-foreground">
          <DraftActions
            editor={editor}
            controls={controls}
            upload={() => void upload()}
            discard={() => {
              editor.discard()
              setExpanded(false)
              restore()
            }}
            expanded={expanded}
            toggle={() => setExpanded(!expanded)}
          />
          {expanded && <DraftReview upload={() => void upload()} {...props} />}
        </Stack>
      )}
    </>
  )
}
