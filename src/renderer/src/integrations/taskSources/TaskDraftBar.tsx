import { TaskUploadStatus, CopyDescription } from './TaskUploadStatus'
import { Button, Group, Stack, Text } from '@mantine/core'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import type { TaskItem } from './metadataDraft'
import { TaskDraftReview } from './TaskDraftReview'
import { useTaskSource } from './taskSourceContext'
import type { TaskSourceControls } from './useTaskSourceControls'
import type { TaskSourceEditor } from './useTaskSourceEditor'

interface Props {
  item: TaskItem
  controls: TaskSourceControls
  editor: TaskSourceEditor
  fields: RefObject<HTMLDivElement | null>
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
      {editor.uploading
        ? 'Uploading to ' + site + '…'
        : editor.retry
          ? 'Upload again'
          : 'Upload to ' + site}
    </Button>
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
      {/* Upload comes last so that no button moves into another's place when the review toggles. */}
      <Button size="xs" className={secondaryClass} aria-expanded={expanded} onClick={toggle}>
        {expanded ? 'Hide changes' : 'View changes'}
      </Button>
      {editor.changes.some((change) => change.field === 'description') && (
        <CopyDescription html={editor.description} />
      )}
      <Button size="xs" className={secondaryClass} disabled={disabled} onClick={discard}>
        Discard
      </Button>
      {!expanded && <UploadButton editor={editor} controls={controls} upload={upload} />}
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
      <TaskUploadStatus editor={editor} />
      {(editor.dirty || editor.uploading) && (
        <Stack ref={bar} gap="xs" className="rounded bg-background-secondary p-3 text-foreground">
          {!editor.uploading && editor.error && (
            <Text role="alert" size="sm" className="!text-danger">
              Not uploaded: {editor.error}
            </Text>
          )}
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
          {expanded && (
            <TaskDraftReview item={props.item} controls={controls} changes={editor.changes}>
              <UploadButton editor={editor} controls={controls} upload={() => void upload()} />
            </TaskDraftReview>
          )}
        </Stack>
      )}
    </>
  )
}
