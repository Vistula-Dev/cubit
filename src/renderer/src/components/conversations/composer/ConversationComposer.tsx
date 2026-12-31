import type {
  AvailableModelTarget,
  ConversationModelTarget
} from '../../../../../shared/modelTargets'
import type { ConversationStage } from '../ConversationHeader'
import { Divider, Group, Stack, Text } from '@mantine/core'
import { UploadSimpleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { ConversationAttachment, QueuedMessage } from '../../../../../shared/conversations'
import type { Preferences } from '../../../../../shared/settings'
import type { Editor } from '@tiptap/react'
import { ConfirmationModal } from '../../ConfirmationModal'
import { ModelTargetSelect } from '../../modelTargets/ModelTargetSelect'
import { hasSeveralLines } from '../../richTextEditor/editorEvents'
import { RichTextEditor } from '../../richTextEditor/RichTextEditor'
import { isEditorBlank } from '../../richTextEditor/useDescriptionEditor'
import { useSettings } from '../../workbench/useSettings'
import { useWorkbenchCommands } from '../../workbench/useWorkbenchCommands'
import type { ReportError, SendMessage } from '../useConversation'
import { AttachButton } from './AttachButton'
import { ConversationAttachments } from './ConversationAttachments'
import { PermissionSelect, ReadOnlyLabel } from './PermissionSelect'
import { QueuedMessages } from './QueuedMessages'
import { SendButton } from './SendButton'
import { DraftShapeStore } from './sendButtonGuard'
import type { ConversationAccess } from './useConversationPermission'
import { useFileDrop } from './useFileDrop'
import { useMessageAttachments, type MessageAttachments } from './useMessageAttachments'
import { useMessageBranch } from './useMessageBranch'
import { useMessageDraft, type MessageDraft } from './useMessageDraft'
import { useMessageSending } from './useMessageSending'
import { WorktreeBar } from './WorktreeBar'

interface ComposerProps {
  advisory?: boolean
  autoFocus?: boolean
  onAutoFocused?: () => void
  stage: ConversationStage
  active: boolean
  blocked: boolean
  access: ConversationAccess
  disabled: boolean
  conversationId?: string
  projectId?: string
  workItemId: string | null
  target: ConversationModelTarget | null
  targetIsDefault: boolean
  targets: AvailableModelTarget[]
  onTarget: (target: ConversationModelTarget) => Promise<void>
  /** Why the last action in the Conversation failed. */
  error: string | null
  onError: ReportError
  onSend: SendMessage
  onStop: () => Promise<void>
  queuedMessages?: QueuedMessage[]
  onRemoveQueued?: (messageId: string) => Promise<void>
  onResumeQueue?: (confirmReopenImplementation?: boolean) => Promise<void>
  onPreviewAttachment: (attachment: ConversationAttachment) => void
}

function DropOverlay({ available }: { available: boolean }): React.JSX.Element {
  return (
    <Stack
      role="status"
      gap={6}
      align="center"
      justify="center"
      className="pointer-events-none absolute inset-0 z-10 rounded-lg bg-background-secondary/40 text-foreground"
    >
      <UploadSimpleIcon aria-hidden size={28} />
      <Text fw={600}>
        {available ? 'Drop to attach' : 'Attachments unavailable for this model'}
      </Text>
    </Stack>
  )
}

function MessageInput({
  draft: { editor, initialHtml },
  files,
  locked,
  autoFocus,
  onAutoFocused,
  projectId,
  conversationId,
  target,
  sendWith,
  onReady,
  onChange,
  onSend,
  onPreviewAttachment
}: Pick<
  ComposerProps,
  'autoFocus' | 'onAutoFocused' | 'projectId' | 'conversationId' | 'target' | 'onPreviewAttachment'
> & {
  draft: MessageDraft
  files: MessageAttachments
  locked: boolean
  sendWith: Preferences['conversation.sendWith']
  onReady: (editor: Editor) => void
  onChange: (editor: Editor) => void
  onSend: (opposite: boolean) => void
}): React.JSX.Element {
  return (
    <>
      <RichTextEditor
        autoFocus={autoFocus}
        onAutoFocused={onAutoFocused}
        description={initialHtml}
        editorRef={editor}
        hideLabel
        hideToolbar
        label="Message"
        onReady={onReady}
        onDocumentChange={onChange}
        sendWith={sendWith}
        onSendShortcut={onSend}
        parseMarkdownPaste
        skillContext={
          projectId || conversationId
            ? { projectId, conversationId, target, disabled: locked }
            : undefined
        }
        placeholder="Ask the agent..."
      />
      <ConversationAttachments
        items={files.items}
        queue={files.queue}
        policy={files.policy}
        disabled={locked}
        onPreview={onPreviewAttachment}
      />
      {files.storageError && (
        <Text role="alert" size="sm">
          {files.storageError}
        </Text>
      )}
    </>
  )
}

function MessageOptions({
  access,
  stage,
  active,
  disabled,
  target,
  targetIsDefault,
  targets,
  onTarget
}: Pick<
  ComposerProps,
  'access' | 'stage' | 'active' | 'disabled' | 'target' | 'targetIsDefault' | 'targets' | 'onTarget'
>): React.JSX.Element {
  return (
    <Group gap="xs">
      <ModelTargetSelect
        active={active}
        disabled={disabled || stage === 'review'}
        id="conversation-model-target"
        isDefault={targetIsDefault}
        showHarness
        showLabels={false}
        onSelect={(next) => void onTarget(next)}
        selected={target}
        targets={targets}
      />
      <Divider
        className="!h-5 !self-center"
        color="var(--color-foreground-secondary)"
        opacity={0.4}
        orientation="vertical"
      />
      {access.readOnly ? (
        <ReadOnlyLabel tooltip={access.readOnlyTooltip} />
      ) : (
        <PermissionSelect
          permission={access.displayedPermission}
          allowRestricted={access.allowRestricted}
          disabled={active}
          onChange={access.select}
        />
      )}
    </Group>
  )
}

export function ConversationComposer(props: ComposerProps): React.JSX.Element {
  const {
    access,
    advisory = false,
    active,
    blocked,
    disabled,
    conversationId,
    projectId,
    workItemId
  } = props
  const { target, targets, onStop, queuedMessages = [], onRemoveQueued, onResumeQueue } = props
  const files = useMessageAttachments(
    targets.find(
      ({ providerId, modelId }) => providerId === target?.providerId && modelId === target?.modelId
    )?.capabilities
  )
  const draft = useMessageDraft(files)
  const [draftShape] = useState(
    () => new DraftShapeStore({ hasText: !draft.isEmpty(), severalLines: false })
  )
  const updateDraftShape = (editor: Editor): void =>
    draftShape.set({ hasText: !isEditorBlank(editor), severalLines: hasSeveralLines(editor) })
  const writable = !access.readOnly && access.permission !== 'restricted'
  const git = useMessageBranch({ projectId, workItemId, active, writable })
  const sendUnavailable = disabled || blocked || (active && !conversationId)
  const { 'conversation.whileActive': whileActive, 'conversation.sendWith': sendWith } =
    useSettings().reply.settings
  const message = useMessageSending({
    unavailable: sendUnavailable,
    active,
    whileActive,
    draft,
    files,
    git: advisory ? null : git,
    permission: access.permission,
    onSend: props.onSend,
    onError: props.onError
  })
  const sendLocked = sendUnavailable || message.sending
  const drop = useFileDrop({
    locked: sendLocked,
    available: files.available,
    onFiles: message.attach
  })
  useWorkbenchCommands([{ id: 'run.stop', enabled: active, run: () => void onStop() }])

  return (
    <Stack
      gap={0}
      data-file-dragging={drop.dragging || undefined}
      className={`conversation-composer relative min-h-0 ${workItemId ? 'shrink-0' : 'flex-1'} rounded-xl ${drop.dragging ? '[&_[contenteditable]]:pointer-events-none' : ''}`}
      onPaste={(event) => {
        if (!event.clipboardData.files.length) return
        event.preventDefault()
        message.attach(event.clipboardData.files)
      }}
      {...drop.handlers}
    >
      {onRemoveQueued && onResumeQueue && (
        <QueuedMessages
          messages={queuedMessages}
          onRemove={onRemoveQueued}
          onResume={onResumeQueue}
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-transparent bg-background-secondary p-3">
        <div
          className={`relative min-h-0 overflow-y-auto rounded-lg transition-shadow ${drop.dragging ? 'ring-2 ring-foreground/30' : ''}`}
        >
          {drop.dragging && <DropOverlay available={files.available} />}
          <MessageInput
            {...props}
            draft={draft}
            files={files}
            locked={sendLocked}
            sendWith={sendWith}
            onReady={updateDraftShape}
            onChange={(editor) => {
              draft.save(editor)
              updateDraftShape(editor)
            }}
            onSend={(opposite) => void message.send(opposite)}
          />
        </div>
        <Group className="shrink-0" justify="space-between" mt="sm" wrap="wrap">
          <MessageOptions {...props} />
          <Group gap="xs">
            <AttachButton
              policy={files.policy}
              disabled={sendLocked || !files.available}
              onFiles={message.attach}
            />
            <SendButton
              active={active}
              whileActive={whileActive}
              sendWith={sendWith}
              draftShape={draftShape}
              hasFiles={files.ready.length > 0}
              sending={message.sending}
              disabled={sendLocked || files.pending}
              onSend={message.send}
              onStop={onStop}
            />
          </Group>
        </Group>
      </div>
      {!advisory && <WorktreeBar git={git} active={active} writable={writable} />}
      {props.error && (
        <Text role="alert" size="sm">
          {props.error}
        </Text>
      )}
      {message.confirming && (
        <ConfirmationModal
          title="Switch branch"
          text={`Switch to unowned branch ${message.confirming}? This may carry working tree changes into that branch.`}
          confirmLabel="Switch and send"
          onConfirm={() => void message.confirm()}
          onCancel={message.cancel}
        />
      )}
    </Stack>
  )
}
