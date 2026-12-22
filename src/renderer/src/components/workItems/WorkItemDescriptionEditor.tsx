import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import StarterKit from '@tiptap/starter-kit'
import {
  ActionIcon,
  Box,
  Divider,
  Group,
  Menu,
  Notification,
  Portal,
  Stack,
  Text,
  Tooltip,
  Transition
} from '@mantine/core'
import {
  CodeBlockIcon,
  CaretDownIcon,
  CodeIcon,
  CheckIcon,
  CopyIcon,
  MarkdownLogoIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  MinusIcon,
  QuotesIcon,
  TextBIcon,
  TextHIcon,
  TextItalicIcon,
  TextStrikethroughIcon
} from '@phosphor-icons/react'
import { handleMarkdownTextInput } from '@renderer/components/workItems/MarkdownTextInput'
import { convertHtmlToMarkdown } from '@renderer/utils/convertHtmlToMarkdown'
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ElementType,
  type ReactNode,
  type Ref
} from 'react'
import { ConversationSkillMention } from '../conversations/ConversationSkillMention'
import { registerRichEditor } from '../workspace/useWorkbenchEditing'
import { ConversationSkillMenu } from '../conversations/ConversationSkillMenu'
import type { ConversationSkillContext } from '../conversations/useConversationSkills'

export interface DescriptionEditorHandle {
  getHTML: () => string
  clear: () => void
}

interface WorkItemDescriptionEditorProps {
  editorRef?: Ref<DescriptionEditorHandle>

  description: string
  onDescriptionChange: (description: string) => void
  label?: string
  hideLabel?: boolean
  hideToolbar?: boolean
  inline?: boolean
  placeholder?: string
  onSendShortcut?: () => void
  parseMarkdownPaste?: boolean
  skillContext?: ConversationSkillContext
}

interface EditorActionProps {
  active: boolean
  children: ReactNode
  label: string
  onClick: () => void
  shortcut?: string
}

interface EditorToolbarAction {
  active: boolean
  icon: ElementType
  label: string
  onClick: () => void
  shortcut?: string
}

const modifierKey =
  typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent) ? 'Cmd' : 'Ctrl'
const tooltipStyles = {
  tooltip: {
    backgroundColor: 'var(--color-background-secondary)',
    color: 'var(--color-foreground)'
  }
}

function shortcut(keys: string): string {
  return `${modifierKey} + ${keys}`
}

function EditorAction({
  active,
  children,
  label,
  onClick,
  shortcut
}: EditorActionProps): React.JSX.Element {
  return (
    <Tooltip
      label={
        <Stack gap={0}>
          <Text size="sm">{label}</Text>
          {shortcut && (
            <Text c="dimmed" size="xs">
              {shortcut}
            </Text>
          )}
        </Stack>
      }
      styles={tooltipStyles}
    >
      <ActionIcon
        aria-label={label}
        className="hover:!bg-background-secondary"
        onClick={onClick}
        onMouseDown={(event) => event.preventDefault()}
        style={{
          backgroundColor: active ? 'var(--color-background-secondary)' : undefined,
          color: `var(--color-foreground${active ? '' : '-secondary'})`
        }}
        variant="transparent"
      >
        {children}
      </ActionIcon>
    </Tooltip>
  )
}

function EditorToolbarActions({ actions }: { actions: EditorToolbarAction[] }): React.JSX.Element {
  return (
    <Group gap={4}>
      {actions.map(({ active, icon: Icon, label, onClick, shortcut }) => (
        <EditorAction
          active={active}
          key={label}
          label={label}
          onClick={onClick}
          shortcut={shortcut}
        >
          <Icon size={16} weight="bold" />
        </EditorAction>
      ))}
    </Group>
  )
}

function HeadingMenu({ editor }: { editor: Editor }): React.JSX.Element {
  const active = editor.isActive('heading')

  return (
    <Menu position="bottom-start" shadow="md" width={220}>
      <Menu.Target>
        <Tooltip label="Heading" styles={tooltipStyles}>
          <ActionIcon
            aria-label="Heading"
            className="!bg-transparent hover:!bg-background-secondary"
            onMouseDown={(event) => event.preventDefault()}
            size="lg"
            style={{
              color: `var(--color-foreground${active ? '' : '-secondary'})`
            }}
            variant="transparent"
          >
            <Group gap={2} wrap="nowrap">
              <TextHIcon size={16} weight="bold" />
              <CaretDownIcon size={12} weight="bold" />
            </Group>
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown className="!border !border-foreground-secondary !bg-background-secondary">
        {([1, 2, 3, 4, 5, 6] as const).map((level) => (
          <Menu.Item
            className="hover:!bg-background-secondary"
            key={level}
            onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
            rightSection={
              <Text c="dimmed" size="xs">
                {shortcut(`Alt + ${level}`)}
              </Text>
            }
            style={{
              backgroundColor: editor.isActive('heading', { level })
                ? 'var(--color-background-secondary)'
                : undefined,
              color: editor.isActive('heading', { level })
                ? 'var(--color-foreground)'
                : 'var(--mantine-color-dimmed)'
            }}
          >
            Heading {level}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

function getDecorationActions(editor: Editor): EditorToolbarAction[] {
  return [
    {
      active: editor.isActive('bold'),
      icon: TextBIcon,
      label: 'Bold',
      onClick: () => editor.chain().focus().toggleBold().run(),
      shortcut: shortcut('B')
    },
    {
      active: editor.isActive('italic'),
      icon: TextItalicIcon,
      label: 'Italic',
      onClick: () => editor.chain().focus().toggleItalic().run(),
      shortcut: shortcut('I')
    },
    {
      active: editor.isActive('strike'),
      icon: TextStrikethroughIcon,
      label: 'Strikethrough',
      onClick: () => editor.chain().focus().toggleStrike().run()
    },
    {
      active: editor.isActive('code'),
      icon: CodeIcon,
      label: 'Inline code',
      onClick: () => editor.chain().focus().toggleCode().run(),
      shortcut: shortcut('E')
    }
  ]
}

function getListActions(editor: Editor): EditorToolbarAction[] {
  return [
    {
      active: editor.isActive('bulletList'),
      icon: ListBulletsIcon,
      label: 'Bullet list',
      onClick: () => editor.chain().focus().toggleBulletList().run(),
      shortcut: shortcut('Shift + 8')
    },
    {
      active: editor.isActive('orderedList'),
      icon: ListNumbersIcon,
      label: 'Ordered list',
      onClick: () => editor.chain().focus().toggleOrderedList().run(),
      shortcut: shortcut('Shift + 7')
    }
  ]
}

function getBlockActions(editor: Editor): EditorToolbarAction[] {
  return [
    {
      active: editor.isActive('blockquote'),
      icon: QuotesIcon,
      label: 'Quote',
      onClick: () => editor.chain().focus().toggleBlockquote().run()
    },
    {
      active: editor.isActive('codeBlock'),
      icon: CodeBlockIcon,
      label: 'Code block',
      onClick: () => editor.chain().focus().toggleCodeBlock().run(),
      shortcut: shortcut('Alt + C')
    }
  ]
}

function EditorToolbar({ editor }: { editor: Editor }): React.JSX.Element {
  return (
    <Group gap={4} wrap="nowrap">
      <HeadingMenu editor={editor} />
      <Divider orientation="vertical" />
      <EditorToolbarActions actions={getDecorationActions(editor)} />
      <Divider orientation="vertical" />
      <EditorToolbarActions actions={getListActions(editor)} />
      <Divider orientation="vertical" />
      <EditorToolbarActions actions={getBlockActions(editor)} />
      <Divider orientation="vertical" />
      <EditorToolbarActions
        actions={[
          {
            active: false,
            icon: MinusIcon,
            label: 'Horizontal rule',
            onClick: () => editor.chain().focus().setHorizontalRule().run()
          }
        ]}
      />
    </Group>
  )
}

function MarkdownCopy({ editor }: { editor: Editor | null }): React.JSX.Element {
  const [copiedAt, setCopiedAt] = useState<number>()

  useEffect(() => {
    if (!copiedAt) return
    const timeout = window.setTimeout(() => setCopiedAt(undefined), 3000)
    return () => window.clearTimeout(timeout)
  }, [copiedAt])

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(await convertHtmlToMarkdown(editor?.getHTML() ?? ''))
    setCopiedAt(Date.now())
  }

  return (
    <>
      <Tooltip label="Copy as Markdown" styles={tooltipStyles}>
        <ActionIcon
          aria-label="Copy as Markdown"
          className="!text-foreground-secondary hover:!bg-background hover:!text-foreground"
          onClick={() => void copy()}
          onMouseDown={(event) => event.preventDefault()}
          size="sm"
          variant="subtle"
        >
          <CopyIcon size={16} />
        </ActionIcon>
      </Tooltip>
      <Portal>
        <Transition duration={200} mounted={Boolean(copiedAt)} transition="slide-up">
          {(styles) => (
            <Notification
              className="w-80 !bg-background-secondary !text-foreground"
              icon={<CheckIcon size={16} />}
              style={{
                ...styles,
                bottom: 'var(--mantine-spacing-xl)',
                position: 'fixed',
                right: 'var(--mantine-spacing-xl)',
                zIndex: 1000
              }}
              styles={{ description: { color: 'var(--color-foreground)' } }}
              withCloseButton={false}
            >
              Copied to clipboard
            </Notification>
          )}
        </Transition>
      </Portal>
    </>
  )
}

function EditorPlaceholder({
  editor,
  placeholder
}: {
  editor: Editor
  placeholder: string
}): React.JSX.Element | null {
  const visible = useEditorState({
    editor,
    selector: ({ editor }) =>
      Boolean(
        editor?.isEmpty &&
        editor.state.doc.content.content.every((node) => node.type.name === 'paragraph')
      )
  })
  return visible ? (
    <span
      aria-hidden
      className="pointer-events-none absolute left-2.5 top-2.5 text-foreground-secondary"
    >
      {placeholder}
    </span>
  ) : null
}

export function WorkItemDescriptionEditor({
  editorRef,
  description,
  onDescriptionChange,
  label = 'Description',
  hideLabel = false,
  hideToolbar = false,
  inline = false,
  placeholder,
  onSendShortcut,
  parseMarkdownPaste = false,
  skillContext
}: WorkItemDescriptionEditorProps): React.JSX.Element {
  const editorContent = useRef(description)
  const sendShortcut = useRef(onSendShortcut)
  useEffect(() => {
    sendShortcut.current = onSendShortcut
  }, [onSendShortcut])
  const editor: Editor | null = useEditor({
    content: description,
    editorProps: {
      attributes: {
        class: 'min-h-24 cursor-text outline-none',
        role: 'textbox',
        spellcheck: 'true',
        autocorrect: 'off',
        'aria-label': label === 'Message' ? 'Message Codex' : label,
        ...(placeholder ? { 'aria-placeholder': placeholder } : {})
      },
      handleTextInput: handleMarkdownTextInput,
      handleKeyDown: (_view, event) => {
        if (
          sendShortcut.current &&
          event.key === 'Enter' &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.metaKey &&
          !event.isComposing
        ) {
          if (event.shiftKey) {
            if (!editor?.isActive('listItem')) return false
            const handled = editor.state.selection.$from.parent.content.size
              ? editor.commands.splitListItem('listItem')
              : editor.commands.liftListItem('listItem')
            if (handled) event.preventDefault()
            return handled
          }
          event.preventDefault()
          sendShortcut.current()
          return true
        }
        return false
      },
      handlePaste: (_view, event) => {
        if (!parseMarkdownPaste || event.clipboardData?.files.length) return false
        const value = event.clipboardData?.getData('text/plain')
        if (
          !value ||
          !/(^\s{0,3}(?:#{1,6} |[-*+] |\d+\. |> |```|\|.+\|)|\*\*|__|~~|\[[^\]]+\]\([^)]+\))/m.test(
            value
          )
        )
          return false
        const html = renderToStaticMarkup(
          <ReactMarkdown rehypePlugins={[rehypeRaw, rehypeSanitize]} remarkPlugins={[remarkGfm]}>
            {value}
          </ReactMarkdown>
        )
        editor?.commands.insertContent(html)
        return true
      }
    },
    extensions: [
      StarterKit.configure({
        code: { HTMLAttributes: { spellcheck: 'false' } },
        codeBlock: { HTMLAttributes: { spellcheck: 'false' } }
      }),
      ...(skillContext ? [ConversationSkillMention] : [])
    ],
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      editorContent.current = editor.getHTML()
      onDescriptionChange(editorContent.current)
    },
    shouldRerenderOnTransaction: !hideToolbar
  })

  useEffect(() => (editor ? registerRichEditor(editor) : undefined), [editor])

  useImperativeHandle(
    editorRef,
    () => ({
      getHTML: () => editor?.getHTML() ?? editorContent.current,
      clear: () => {
        editor?.commands.clearContent()
      }
    }),
    [editor]
  )

  useEffect(() => {
    if (editor && description !== editorContent.current) {
      editor.commands.setContent(description, { emitUpdate: false })
      editorContent.current = description
    }
  }, [description, editor])

  return (
    <Stack gap={4} className={inline ? 'work-item-inline-description' : undefined}>
      {!hideLabel && (
        <Text fw={500} size="sm">
          {label}
        </Text>
      )}
      {inline && hideToolbar && <Box h={28} aria-hidden />}
      {!hideToolbar && (
        <Group
          className={inline ? 'work-item-description-controls' : undefined}
          justify="space-between"
          wrap="nowrap"
        >
          {editor && <EditorToolbar editor={editor} />}
          <Group gap={2} wrap="nowrap">
            <Tooltip label="Markdown is supported" styles={tooltipStyles}>
              <span
                aria-label="Markdown is supported"
                className="flex size-7 cursor-help items-center justify-center text-foreground-secondary"
                role="img"
                tabIndex={0}
              >
                <MarkdownLogoIcon aria-hidden size={18} />
              </span>
            </Tooltip>
            <MarkdownCopy editor={editor} />
          </Group>
        </Group>
      )}
      <Box
        className={`work-item-description-editor relative rounded-md ${inline ? 'bg-background focus-within:bg-background-secondary' : 'bg-background-secondary'}`}
        p="xs"
      >
        {placeholder && editor && <EditorPlaceholder editor={editor} placeholder={placeholder} />}
        {editor && skillContext ? (
          <ConversationSkillMenu
            key={`${skillContext.conversationId ?? skillContext.projectId}:${skillContext.target?.providerId}:${skillContext.target?.modelId}:${skillContext.target?.effort}`}
            editor={editor}
            context={skillContext}
          >
            <EditorContent editor={editor} />
          </ConversationSkillMenu>
        ) : (
          <EditorContent editor={editor} />
        )}
      </Box>
    </Stack>
  )
}
