import type { Editor } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { ActionIcon, Box, Divider, Group, Menu, Stack, Text, Tooltip } from '@mantine/core'
import {
  CodeBlockIcon,
  CodeIcon,
  InfoIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  MinusIcon,
  QuotesIcon,
  TextBIcon,
  TextHIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon
} from '@phosphor-icons/react'
import { handleMarkdownTextInput } from '@renderer/components/MarkdownTextInput'
import { useEffect, useRef, type ElementType, type ReactNode } from 'react'

interface WorkItemDescriptionEditorProps {
  description: string
  onDescriptionChange: (description: string) => void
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
            <Text size="xs" style={{ color: 'var(--color-foreground-secondary)' }}>
              {shortcut}
            </Text>
          )}
        </Stack>
      }
      styles={tooltipStyles}
    >
      <ActionIcon
        aria-label={label}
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
            onMouseDown={(event) => event.preventDefault()}
            style={{
              backgroundColor: active ? 'var(--color-background-secondary)' : undefined,
              color: `var(--color-foreground${active ? '' : '-secondary'})`
            }}
            variant="transparent"
          >
            <TextHIcon size={16} weight="bold" />
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        {([1, 2, 3, 4, 5, 6] as const).map((level) => (
          <Menu.Item
            key={level}
            onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
            rightSection={
              <Text size="xs" style={{ color: 'var(--color-foreground-secondary)' }}>
                {shortcut(`Alt + ${level}`)}
              </Text>
            }
            style={{
              backgroundColor: editor.isActive('heading', { level })
                ? 'var(--color-background-secondary)'
                : undefined,
              color: editor.isActive('heading', { level })
                ? 'var(--color-foreground)'
                : 'var(--color-foreground-secondary)'
            }}
          >
            Heading {level}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

function EditorToolbar({ editor }: { editor: Editor }): React.JSX.Element {
  const decorations = [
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
      active: editor.isActive('underline'),
      icon: TextUnderlineIcon,
      label: 'Underline',
      onClick: () => editor.chain().focus().toggleUnderline().run(),
      shortcut: shortcut('U')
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
  const lists = [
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
  const blocks = [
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

  return (
    <Group gap={4} wrap="nowrap">
      <HeadingMenu editor={editor} />
      <Divider orientation="vertical" />
      <EditorToolbarActions actions={decorations} />
      <Divider orientation="vertical" />
      <EditorToolbarActions actions={lists} />
      <Divider orientation="vertical" />
      <EditorToolbarActions actions={blocks} />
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

export function WorkItemDescriptionEditor({
  description,
  onDescriptionChange
}: WorkItemDescriptionEditorProps): React.JSX.Element {
  const editorContent = useRef(description)
  const editor = useEditor({
    content: description,
    editorProps: {
      attributes: {
        class: 'min-h-24 cursor-text outline-none'
      },
      handleTextInput: handleMarkdownTextInput
    },
    extensions: [StarterKit],
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      editorContent.current = editor.getHTML()
      onDescriptionChange(editorContent.current)
    },
    shouldRerenderOnTransaction: true
  })

  useEffect(() => {
    if (editor && description !== editorContent.current) {
      editor.commands.setContent(description, { emitUpdate: false })
      editorContent.current = description
    }
  }, [description, editor])

  return (
    <Stack gap={4}>
      <Text fw={500} size="sm">
        Description
      </Text>
      {editor && <EditorToolbar editor={editor} />}
      <Box className="work-item-description-editor rounded-md bg-background-secondary" p="xs">
        <EditorContent editor={editor} />
      </Box>
      <Group gap={2}>
        <Text c="dimmed" size="xs">
          Markdown is supported
        </Text>
        <Tooltip
          label={
            <Stack gap={2}>
              <Text size="sm">Markdown shortcuts</Text>
              <Text size="xs"># heading · - list · 1. ordered list · &gt; quote</Text>
              <Text size="xs">**bold** · *italic* · ~~strikethrough~~ · `code`</Text>
              <Text size="xs">``` code block</Text>
            </Stack>
          }
          multiline
          styles={tooltipStyles}
          w={360}
        >
          <ActionIcon
            aria-label="Show Markdown shortcuts"
            color="dimmed"
            size="xs"
            variant="subtle"
          >
            <InfoIcon size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </Stack>
  )
}
