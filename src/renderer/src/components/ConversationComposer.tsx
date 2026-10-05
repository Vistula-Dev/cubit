import { ActionIcon, Button, Divider, Group, Select, Stack, Text, Tooltip } from '@mantine/core'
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
  WarningIcon,
  XIcon
} from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import type {
  AvailableModelTarget,
  ConversationAttachment,
  ConversationModelTarget,
  ConversationPermission
} from '../../../shared/conversations'
import { convertHtmlToMarkdown } from '../utils/convertHtmlToMarkdown'
import { WorkItemDescriptionEditor } from './WorkItemDescriptionEditor'
import { ModelTargetSelect } from './ModelTargetSelect'
import {
  conversationSelectAppearance,
  conversationSelectWidth
} from './conversationSelectAppearance'

interface ComposerProps {
  active: boolean
  blocked: boolean
  blockedMessage: string | null
  defaultPermission: ConversationPermission
  disabled: boolean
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

async function readAttachment(file: File): Promise<ConversationAttachment> {
  if (file.size > 10 * 1024 * 1024) throw new Error(`${file.name} exceeds 10 MB.`)
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.readAsDataURL(file)
  })
  return { name: file.name, mimeType: file.type, data }
}

export function ConversationComposer({
  active,
  blocked,
  blockedMessage,
  defaultPermission,
  disabled,
  projectId,
  workItemId,
  target,
  targets,
  onTarget,
  onSend,
  onStop,
  onPreviewAttachment
}: ComposerProps): React.JSX.Element {
  const [html, setHtml] = useState('')
  const [attachments, setAttachments] = useState<ConversationAttachment[]>([])
  const [selectedPermission, setPermission] = useState<ConversationPermission | null>(null)
  const permission = selectedPermission ?? defaultPermission
  const PermissionIcon =
    permissionOptions.find(({ value }) => value === permission)?.icon ?? LockSimpleIcon
  const [context, setContext] = useState<GitContext | null>(null)
  const [selectedBranch, setBranch] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const writable = permission !== 'restricted'
  const branch =
    (selectedBranch ?? (writable ? context?.primaryBranch : context?.currentBranch)) || null

  useEffect(() => {
    if (!projectId || active) return
    let cancelled = false
    void window.api.conversations
      .request({ action: 'gitContext', projectId, workItemId })
      .then((reply) => {
        if (!cancelled && reply.ok && reply.gitContext) {
          setContext(reply.gitContext)
          setBranch(null)
        }
      })
    return () => {
      cancelled = true
    }
  }, [active, projectId, workItemId])

  const addFiles = async (files: FileList | File[]): Promise<void> => {
    try {
      if (attachments.length + files.length > 10) throw new Error('Attach at most 10 files.')
      if (
        attachments.reduce((size, file) => size + Math.floor((file.data.length * 3) / 4), 0) +
          Array.from(files).reduce((size, file) => size + file.size, 0) >
        10 * 1024 * 1024
      )
        throw new Error('Attachments exceed 10 MB in total.')
      const next = await Promise.all(Array.from(files, readAttachment))
      setAttachments((current) => [...current, ...next])
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not attach file.')
    }
  }
  const send = async (): Promise<void> => {
    if (active || blocked || disabled) return
    const prompt = await convertHtmlToMarkdown(html)
    if (!prompt.trim() && !attachments.length) return
    const selected = context?.branches.find(({ name }) => name === branch)
    const confirmUnownedBranch =
      writable && selected && !selected.owned
        ? window.confirm(
            `Switch to unowned branch ${selected.name}? This may carry working tree changes into that branch.`
          )
        : false
    if (writable && selected && !selected.owned && !confirmUnownedBranch) return
    try {
      await onSend(prompt.trim() || 'Please inspect the attached files.', {
        permission,
        branch: branch ?? undefined,
        confirmUnownedBranch,
        attachments
      })
      setHtml('')
      setAttachments([])
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Message could not be sent.')
    }
  }

  return (
    <Stack gap={0}>
      <div
        className="rounded-xl bg-background-secondary p-3"
        onPaste={(event) => {
          if (event.clipboardData.files.length) {
            event.preventDefault()
            void addFiles(event.clipboardData.files)
          }
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          void addFiles(event.dataTransfer.files)
        }}
      >
        <WorkItemDescriptionEditor
          description={html}
          hideLabel
          label="Message"
          onDescriptionChange={setHtml}
          onSendShortcut={() => void send()}
          parseMarkdownPaste
          placeholder="Ask Codex..."
        />
        {attachments.length > 0 && (
          <Group gap="xs" mt="xs">
            {attachments.map((file, index) => (
              <Group
                key={`${index}-${file.name}`}
                className="h-8 max-w-full overflow-hidden rounded-full border border-foreground-secondary/20 bg-background"
                gap={0}
                wrap="nowrap"
              >
                <Button
                  className="!h-full !rounded-none !bg-transparent !text-foreground hover:!bg-background-secondary"
                  onClick={() => onPreviewAttachment(file)}
                  size="xs"
                >
                  {file.name}
                </Button>
                <ActionIcon
                  aria-label={`Remove ${file.name}`}
                  className="!h-full !w-8 !rounded-none !border-l !border-foreground-secondary/20 !bg-transparent !text-foreground hover:!bg-background-secondary"
                  onClick={() =>
                    setAttachments((current) => current.filter((_, position) => position !== index))
                  }
                >
                  <XIcon size={14} />
                </ActionIcon>
              </Group>
            ))}
          </Group>
        )}
        <Group justify="space-between" mt="sm" wrap="wrap">
          <Group gap="xs">
            <ModelTargetSelect
              active={active}
              disabled={disabled}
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
            <Group gap={2} wrap="nowrap">
              <Select
                {...conversationSelectAppearance}
                aria-label="Permission level"
                data={permissionOptions.map(({ value, label }) => ({ value, label }))}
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
                value={permission}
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
          </Group>
          <Group gap="xs">
            <input
              aria-label="Attach files"
              hidden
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
              onClick={() => fileInput.current?.click()}
              variant="transparent"
            >
              <PaperclipIcon />
            </ActionIcon>
            <ActionIcon
              aria-label={active ? 'Stop' : 'Send'}
              className="!rounded-full !bg-foreground !text-background disabled:!opacity-50"
              disabled={!active && (disabled || !!blocked || (!html.trim() && !attachments.length))}
              onClick={() => void (active ? onStop() : send())}
              radius="xl"
              size="lg"
            >
              {active ? <StopIcon size={18} /> : <PaperPlaneTiltIcon size={18} />}
            </ActionIcon>
          </Group>
        </Group>
      </div>
      <Group
        className="mx-3 rounded-b-lg bg-background-secondary/60 px-3 py-2"
        justify="space-between"
      >
        <Select
          {...conversationSelectAppearance}
          aria-label="Worktree"
          data={context ? [{ value: context.worktree, label: context.worktreeLabel }] : []}
          disabled={!writable || !context}
          leftSection={<FolderOpenIcon className="text-foreground-secondary" size={16} />}
          placeholder="Worktree"
          style={{ width: conversationSelectWidth(context?.worktreeLabel ?? 'Worktree', 4.5) }}
          value={context?.worktree ?? null}
        />
        <Select
          {...conversationSelectAppearance}
          aria-label="Branch"
          data={context?.branches.map(({ name }) => name) ?? []}
          disabled={!context || active}
          leftSection={<GitBranchIcon className="text-foreground-secondary" size={16} />}
          onChange={setBranch}
          placeholder="Branch"
          style={{ width: conversationSelectWidth(branch ?? 'Branch', 4.5) }}
          value={branch}
        />
      </Group>
      {(error || blockedMessage) && (
        <Text role="alert" size="sm">
          {error ?? blockedMessage}
        </Text>
      )}
    </Stack>
  )
}
