import {
  conversationAttachmentSchema,
  conversationPermissionSchema
} from '../../../../shared/conversations'
import { z } from 'zod'
import { ActionIcon, Divider, Group, Select, Stack, Text, Tooltip } from '@mantine/core'
import {
  FolderOpenIcon,
  GitBranchIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  PaperclipIcon,
  PaperPlaneTiltIcon,
  QuestionIcon,
  ShieldCheckIcon,
  StopIcon,
  UploadSimpleIcon,
  WarningIcon
} from '@phosphor-icons/react'
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { TabContext, useTabGuard, useTabValue } from '../workspace/tabContext'
import { useWorkbenchCommands } from '../workspace/useWorkbenchCommands'
import { AttachmentQueue } from './AttachmentQueue'
import { getAttachmentPolicy, validateAttachments } from '../../../../shared/attachmentPolicy'
import { ConversationAttachments } from './ConversationAttachments'
import type {
  AvailableModelTarget,
  ConversationAttachment,
  ConversationModelTarget,
  ConversationPermission
} from '../../../../shared/conversations'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import {
  WorkItemDescriptionEditor,
  type DescriptionEditorHandle
} from '../workItems/WorkItemDescriptionEditor'
import { ModelTargetSelect } from '../modelTargets/ModelTargetSelect'
import {
  conversationSelectAppearance,
  conversationSelectWidth
} from '../modelTargets/conversationSelectAppearance'

const savedAttachmentsSchema = z.array(conversationAttachmentSchema)
const savedPermissionSchema = conversationPermissionSchema.nullable()
const savedBranchSchema = z.string().nullable()

interface ComposerProps {
  advisory?: boolean
  implementation?: boolean
  review?: boolean
  active: boolean
  blocked: boolean
  defaultPermission: ConversationPermission
  disabled: boolean
  conversationId?: string
  projectId?: string
  workItemId: string | null
  target: ConversationModelTarget | null
  targets: AvailableModelTarget[]
  onTarget: (target: ConversationModelTarget) => Promise<void>
  onSend: (
    prompt: string,
    options: {
      permission: ConversationPermission
      branch?: string
      confirmUnownedBranch?: boolean
      attachments: ConversationAttachment[]
    }
  ) => Promise<void>
  onStop: () => Promise<void>
  onPreviewAttachment: (attachment: ConversationAttachment) => void
}

type GitContext = {
  worktree: string
  worktreeLabel: string
  currentBranch: string
  primaryBranch: string
  branches: { name: string; owned: boolean }[]
}

const permissionOptions = [
  { value: 'restricted', label: 'Restricted', icon: LockSimpleIcon },
  { value: 'alwaysAsk', label: 'Always ask', icon: QuestionIcon },
  { value: 'allowSafe', label: 'Allow safe', icon: ShieldCheckIcon },
  { value: 'allowAll', label: 'Allow all', icon: LockSimpleOpenIcon }
] as const

export function ConversationComposer({
  advisory = false,
  implementation = false,
  review = false,
  active,
  blocked,
  defaultPermission,
  disabled,
  projectId,
  conversationId,
  workItemId,
  target,
  targets,
  onTarget,
  onSend,
  onStop,
  onPreviewAttachment
}: ComposerProps): React.JSX.Element {
  const tab = useContext(TabContext)
  const [initialHtml] = useState(() => tab?.getDraft() ?? '')
  const editor = useRef<DescriptionEditorHandle>(null)
  const sendButton = useRef<HTMLButtonElement>(null)
  const [savedAttachments, setSavedAttachments] = useTabValue(
    'message-attachments',
    savedAttachmentsSchema,
    []
  )
  const [queue] = useState(() => new AttachmentQueue(savedAttachments))
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  const capabilities = targets.find(
    ({ providerId, modelId }) => providerId === target?.providerId && modelId === target?.modelId
  )?.capabilities
  const attachmentPolicy = getAttachmentPolicy(capabilities)
  const attachmentsAvailable =
    !(attachmentPolicy.images === false && attachmentPolicy.fileReferences === false) &&
    attachmentPolicy.maxFiles !== 0 &&
    attachmentPolicy.maxFileBytes !== 0 &&
    attachmentPolicy.maxTotalBytes !== 0
  const attachmentError = validateAttachments(
    items.map(({ file }) => ({ name: file.name, mimeType: file.type, size: file.size })),
    attachmentPolicy
  )
  const attachments = items.flatMap(({ attachment }) => (attachment ? [attachment] : []))
  const pendingFiles = !!attachmentError || items.some(({ status }) => status !== 'ready')
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const sendingRef = useRef(false)
  const [sending, setSending] = useState(false)
  const saveAttachmentsRef = useRef(setSavedAttachments)
  useEffect(() => {
    saveAttachmentsRef.current = setSavedAttachments
  }, [setSavedAttachments])
  useEffect(
    () =>
      queue.subscribe(() => {
        saveAttachmentsRef.current(
          queue.getSnapshot().flatMap(({ attachment }) => (attachment ? [attachment] : []))
        )
      }),
    [queue]
  )
  useEffect(() => () => queue.clear(), [queue])
  useTabGuard('message-draft', {
    transferError: items.some(({ attachment }) => !attachment)
      ? 'Wait for attachments to finish reading, or remove failed attachments before opening a floating window.'
      : undefined,
    get dirty() {
      return (
        !!(editor.current?.getHTML() ?? initialHtml)
          .replace(/<[^>]*>/g, '')
          .replace(/&nbsp;/g, '')
          .trim() || !!items.length
      )
    },
    discard: () => {
      editor.current?.clear()
      queue.clear()
    }
  })
  const [selectedPermission, setPermission] = useTabValue(
    'message-permission',
    savedPermissionSchema,
    null
  )
  const permission =
    implementation && selectedPermission === 'restricted'
      ? defaultPermission
      : (selectedPermission ?? defaultPermission)
  const PermissionIcon =
    permissionOptions.find(({ value }) => value === permission)?.icon ?? LockSimpleIcon
  const [context, setContext] = useState<GitContext | null>(null)
  const [selectedBranch, setBranch] = useTabValue('message-branch', savedBranchSchema, null)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const effectivePermission = advisory ? 'restricted' : permission
  const writable = effectivePermission !== 'restricted'
  const branch =
    (selectedBranch ?? (writable ? context?.primaryBranch : context?.currentBranch)) || null
  const branchOptions = context?.branches.map(({ name }) => ({
    value: name,
    label: name
  }))
  const branchLabel = branchOptions?.find(({ value }) => value === branch)?.label ?? branch

  useEffect(() => {
    if (!projectId || active) return
    let cancelled = false
    void window.api.conversations
      .request({ action: 'gitContext', projectId, workItemId })
      .then((reply) => {
        if (!cancelled && reply.ok) {
          setContext(reply.gitContext)
          setBranch(null)
        }
      })
    return () => {
      cancelled = true
    }
  }, [active, projectId, workItemId, setBranch])

  // Keep the derived button state current without rendering controls for text edits.
  const updateSendAvailability = (html: string): void => {
    if (sendButton.current)
      sendButton.current.disabled =
        !active &&
        (disabled ||
          blocked ||
          sending ||
          pendingFiles ||
          (!html
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, '')
            .trim() &&
            !attachments.length))
  }
  useLayoutEffect(() => {
    updateSendAvailability(editor.current?.getHTML() ?? initialHtml)
  })

  const addFiles = (files: FileList | File[]): void => {
    if (active || disabled || blocked || sendingRef.current) return
    try {
      queue.add(Array.from(files), attachmentPolicy)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not attach file.')
    }
  }
  const send = async (): Promise<void> => {
    if (active || blocked || disabled || pendingFiles || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      const prompt = await convertHtmlToMarkdown(editor.current?.getHTML() ?? initialHtml)
      if (!prompt.trim() && !attachments.length) return
      const selected = context?.branches.find(({ name }) => name === branch)
      const confirmUnownedBranch =
        writable && selected && !selected.owned
          ? window.confirm(
              `Switch to unowned branch ${selected.name}? This may carry working tree changes into that branch.`
            )
          : false
      if (writable && selected && !selected.owned && !confirmUnownedBranch) return
      await onSend(prompt.trim() || 'Please inspect the attached files.', {
        permission: effectivePermission,
        branch: advisory ? undefined : (branch ?? undefined),
        confirmUnownedBranch,
        attachments
      })
      editor.current?.clear()
      queue.clear()
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Message could not be sent.')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  useWorkbenchCommands([
    {
      id: 'run.stop',
      enabled: active,
      run: () => {
        void onStop()
      }
    }
  ])
  return (
    <Stack
      gap={0}
      data-file-dragging={dragging || undefined}
      className={`conversation-composer relative min-h-0 ${workItemId ? 'shrink-0' : 'flex-1'} rounded-xl ${dragging ? '[&_[contenteditable]]:pointer-events-none' : ''}`}
      onPaste={(event) => {
        if (event.clipboardData.files.length) {
          event.preventDefault()
          void addFiles(event.clipboardData.files)
        }
      }}
      onDragEnterCapture={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        dragDepth.current++
        if (!active && !disabled && !blocked && !sending) setDragging(true)
      }}
      onDragLeaveCapture={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragging(false)
      }}
      onDragOverCapture={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect =
          active || disabled || blocked || sending || !attachmentsAvailable ? 'none' : 'copy'
      }}
      onDropCapture={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        dragDepth.current = 0
        setDragging(false)
        addFiles(event.dataTransfer.files)
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-transparent bg-background-secondary p-3">
        <div
          className={`relative min-h-0 overflow-y-auto rounded-lg transition-shadow ${dragging ? 'ring-2 ring-foreground/30' : ''}`}
        >
          {dragging && (
            <Stack
              role="status"
              gap={6}
              align="center"
              justify="center"
              className="pointer-events-none absolute inset-0 z-10 rounded-lg bg-background-secondary/40 text-foreground"
            >
              <UploadSimpleIcon aria-hidden size={28} />
              <Text fw={600}>
                {attachmentsAvailable ? 'Drop to attach' : 'Attachments unavailable for this model'}
              </Text>
            </Stack>
          )}
          <WorkItemDescriptionEditor
            description={initialHtml}
            editorRef={editor}
            hideLabel
            hideToolbar
            label="Message"
            onDescriptionChange={(html) => {
              tab?.setDraft(html)
              updateSendAvailability(html)
            }}
            onSendShortcut={() => void send()}
            parseMarkdownPaste
            skillContext={
              projectId || conversationId
                ? {
                    projectId,
                    conversationId,
                    target,
                    disabled: active || disabled || blocked || sending
                  }
                : undefined
            }
            placeholder="Ask Codex..."
          />
          <ConversationAttachments
            items={items}
            queue={queue}
            policy={attachmentPolicy}
            disabled={active || disabled || blocked || sending}
            onPreview={onPreviewAttachment}
          />
        </div>
        <Group className="shrink-0" justify="space-between" mt="sm" wrap="wrap">
          <Group gap="xs">
            <ModelTargetSelect
              active={active}
              disabled={disabled || review}
              id="conversation-model-target"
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
            {advisory ? (
              <Group gap={4}>
                <LockSimpleIcon aria-hidden size={14} />
                <Text size="xs">Read-only</Text>
              </Group>
            ) : (
              <Group gap={2} wrap="nowrap">
                <Select
                  {...conversationSelectAppearance}
                  aria-label="Permission level"
                  data={(advisory ? [permissionOptions[0]] : permissionOptions)
                    .filter(({ value }) => !implementation || value !== 'restricted')
                    .map(({ value, label }) => ({ value, label }))}
                  disabled={active}
                  leftSection={<PermissionIcon size={16} />}
                  onChange={(value) => setPermission(value as ConversationPermission)}
                  renderOption={({ option }) => {
                    const Icon = permissionOptions.find(({ value }) => value === option.value)?.icon
                    return (
                      <Group gap="xs">
                        {Icon && <Icon size={16} />}
                        {option.label}
                      </Group>
                    )
                  }}
                  style={{
                    width: conversationSelectWidth(
                      permissionOptions.find(({ value }) => value === permission)?.label ??
                        'Permission',
                      4.5
                    )
                  }}
                  value={effectivePermission}
                />
                {permission !== 'allowAll' && (
                  <Tooltip
                    classNames={{ tooltip: '!bg-background !text-foreground' }}
                    label="This runtime may execute commands without an approval request; this command policy is best effort."
                  >
                    <span
                      aria-label="Command policy warning"
                      className="flex size-5 cursor-help items-center justify-center text-kanban-planning"
                      role="img"
                      tabIndex={0}
                    >
                      <WarningIcon aria-hidden size={18} weight="fill" />
                    </span>
                  </Tooltip>
                )}
              </Group>
            )}
          </Group>
          <Group gap="xs">
            <input
              aria-label="Attach files"
              hidden
              disabled={active || disabled || blocked || sending || !attachmentsAvailable}
              accept={
                attachmentPolicy.fileReferences === false
                  ? (attachmentPolicy.imageMimeTypes?.join(',') ?? 'image/*')
                  : undefined
              }
              multiple
              onChange={(event) => {
                if (event.currentTarget.files) void addFiles(event.currentTarget.files)
                event.currentTarget.value = ''
              }}
              ref={fileInput}
              type="file"
            />
            <ActionIcon
              aria-label="Attach files"
              className="!bg-transparent !text-foreground hover:!bg-background"
              disabled={active || disabled || blocked || sending || !attachmentsAvailable}
              onClick={() => fileInput.current?.click()}
              variant="transparent"
            >
              <PaperclipIcon />
            </ActionIcon>
            <ActionIcon
              aria-label={active ? 'Stop' : sending ? 'Sending' : 'Send'}
              className="!rounded-full !bg-foreground !text-background disabled:!opacity-50"
              ref={sendButton}
              disabled={!active && (disabled || blocked || sending || pendingFiles)}
              onClick={() => void (active ? onStop() : send())}
              radius="xl"
              size="lg"
            >
              {active ? <StopIcon size={18} /> : <PaperPlaneTiltIcon size={18} />}
            </ActionIcon>
          </Group>
        </Group>
      </div>
      {!advisory && (
        <Group
          className="mx-3 shrink-0 rounded-b-lg bg-background-secondary/60 px-3 py-2"
          justify="space-between"
        >
          <Select
            {...conversationSelectAppearance}
            aria-label="Worktree"
            data={context ? [{ value: context.worktree, label: context.worktreeLabel }] : []}
            title={context?.worktree}
            disabled={!writable || !context}
            leftSection={<FolderOpenIcon className="text-foreground-secondary" size={16} />}
            placeholder="Worktree"
            style={{ width: conversationSelectWidth(context?.worktreeLabel ?? 'Worktree', 4.5) }}
            value={context?.worktree ?? null}
          />
          <Select
            {...conversationSelectAppearance}
            aria-label="Branch"
            data={branchOptions ?? []}
            title={branch ?? undefined}
            disabled={!context || active}
            leftSection={<GitBranchIcon className="text-foreground-secondary" size={16} />}
            onChange={setBranch}
            placeholder="Branch"
            style={{ width: conversationSelectWidth(branchLabel ?? 'Branch', 4.5) }}
            value={branch}
          />
        </Group>
      )}
      {error && (
        <Text role="alert" size="sm">
          {error}
        </Text>
      )}
    </Stack>
  )
}
