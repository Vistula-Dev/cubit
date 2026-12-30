import { Button, Modal, Stack, TextInput } from '@mantine/core'
import { useState } from 'react'
import type { ConversationSummary } from '../../../../shared/conversations'

interface RenameConversationModalProps {
  conversation: ConversationSummary
  onClose: () => void
  onRename: (conversation: ConversationSummary, title: string) => Promise<void>
}

export function RenameConversationModal({
  conversation,
  onClose,
  onRename
}: RenameConversationModalProps): React.JSX.Element {
  const [title, setTitle] = useState(conversation.title)
  const [saving, setSaving] = useState(false)
  return (
    <Modal opened onClose={onClose} title="Rename Conversation">
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (saving || !title.trim()) return
          setSaving(true)
          return await (async () => {
            await onRename(conversation, title.trim())
            onClose()
          })().finally(() => {
            setSaving(false)
          })
        }}
      >
        <Stack>
          <TextInput
            autoFocus
            label="Conversation title"
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
            maxLength={200}
            required
            disabled={saving}
          />
          <Button
            type="submit"
            className="!bg-background-secondary !text-foreground"
            disabled={saving || !title.trim() || title.trim() === conversation.title}
          >
            Rename
          </Button>
        </Stack>
      </form>
    </Modal>
  )
}
