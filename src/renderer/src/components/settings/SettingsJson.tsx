import { Button, Code, Group, Stack, Text, Textarea } from '@mantine/core'
import { Fragment, useState } from 'react'
import { useSettings } from '../workbench/useSettings'

export const settingsButtonClass =
  '!bg-background-secondary !text-foreground !border-foreground-secondary/30'

export interface JsonDraft {
  text: string
  expectedText: string
}

function JsonActions({
  draft,
  setDraft,
  saving,
  onSave
}: {
  draft: JsonDraft
  setDraft: (draft: JsonDraft) => void
  saving: boolean
  onSave: () => void
}): React.JSX.Element {
  const { reply, request } = useSettings()
  return (
    <Group>
      <Button
        className={settingsButtonClass}
        disabled={saving || draft.text === reply.text || draft.expectedText !== reply.text}
        onClick={onSave}
      >
        Save JSON
      </Button>
      <Button
        className={settingsButtonClass}
        disabled={saving}
        onClick={() =>
          void request({ action: 'state' }).then((next) =>
            setDraft({ text: next.text, expectedText: next.text })
          )
        }
      >
        Reload JSON
      </Button>
    </Group>
  )
}

function UnknownSettings({ names }: { names: string[] }): React.JSX.Element | null {
  if (names.length === 0) return null
  return (
    <Text size="sm" className="break-words">
      Not used by this version:{' '}
      {names.map((name, index) => (
        <Fragment key={name}>
          {index > 0 && ', '}
          <Code className="!bg-background-secondary !text-foreground">{name}</Code>
        </Fragment>
      ))}
    </Text>
  )
}

function JsonEditor({
  draft,
  setDraft,
  saving,
  onSave
}: {
  draft: JsonDraft
  setDraft: (draft: JsonDraft) => void
  saving: boolean
  onSave: () => void
}): React.JSX.Element {
  const { reply } = useSettings()
  return (
    <Stack>
      <Text size="sm">
        Edit the same settings file used by the UI. Omitted settings use application defaults.
      </Text>
      <Textarea
        spellCheck={false}
        label="Settings JSON"
        disabled={saving}
        autosize
        minRows={16}
        maxRows={28}
        styles={{ input: { fontFamily: 'monospace' } }}
        value={draft.text}
        onChange={(event) => setDraft({ ...draft, text: event.currentTarget.value })}
      />
      <UnknownSettings names={reply.unknownKeys} />
      {draft.expectedText !== reply.text && (
        <Text role="alert">
          The settings file changed. Reload before saving, or copy your edits first.
        </Text>
      )}
      <JsonActions draft={draft} setDraft={setDraft} saving={saving} onSave={onSave} />
    </Stack>
  )
}

export function SettingsJson({
  edit,
  setEdit
}: {
  edit: JsonDraft | null
  setEdit: (draft: JsonDraft | null) => void
}): React.JSX.Element {
  const { reply, request } = useSettings()
  const draft =
    edit && edit.text !== edit.expectedText ? edit : { text: reply.text, expectedText: reply.text }
  const [saving, setSaving] = useState(false)
  const save = async (): Promise<void> => {
    setSaving(true)
    const next = await request({ action: 'write', ...draft })
    if (next.ok) setEdit(null)
    setSaving(false)
  }
  return <JsonEditor draft={draft} setDraft={setEdit} saving={saving} onSave={() => void save()} />
}
