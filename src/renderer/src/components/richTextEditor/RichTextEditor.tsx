import { EditorContent, useEditorState, type Editor } from '@tiptap/react'
import { Box, Stack, Text } from '@mantine/core'
import { EditorControls } from './EditorControls'
import { SkillMenu } from './SkillMenu'
import { useDescriptionEditor, type DescriptionEditorOptions } from './useDescriptionEditor'
import type { SkillContext } from './useConversationSkills'

interface RichTextEditorProps extends DescriptionEditorOptions {
  hideLabel?: boolean
  inline?: boolean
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
      editor.isEmpty &&
      editor.state.doc.content.content.every((node) => node.type.name === 'paragraph')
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

function skillMenuKey({ conversationId, projectId, target }: SkillContext): string {
  return [conversationId ?? projectId, target?.providerId, target?.modelId, target?.effort].join(
    ':'
  )
}

export function RichTextEditor({
  hideLabel = false,
  inline = false,
  label = 'Description',
  ...options
}: RichTextEditorProps): React.JSX.Element {
  const { hideToolbar = false, placeholder, skillContext } = options
  const editor = useDescriptionEditor({ ...options, label })

  return (
    <Stack gap={4} className={inline ? 'work-item-inline-description' : undefined}>
      {!hideLabel && (
        <Text fw={500} size="sm">
          {label}
        </Text>
      )}
      {inline && hideToolbar && <Box h={28} aria-hidden />}
      {!hideToolbar && <EditorControls editor={editor} inline={inline} />}
      <Box
        className={`work-item-description-editor relative rounded-md ${inline ? 'bg-background focus-within:bg-background-secondary' : 'bg-background-secondary'}`}
        p="xs"
      >
        {placeholder && editor && <EditorPlaceholder editor={editor} placeholder={placeholder} />}
        {editor && skillContext ? (
          <SkillMenu key={skillMenuKey(skillContext)} editor={editor} context={skillContext}>
            <EditorContent editor={editor} />
          </SkillMenu>
        ) : (
          <EditorContent editor={editor} />
        )}
      </Box>
    </Stack>
  )
}
