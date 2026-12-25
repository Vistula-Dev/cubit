# Interaction evidence · richTextEditor

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## EditorControls.tsx

[Open source](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx)

- [L66](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L66) `onClick,`
- [L70](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L70) `Tooltip { <Stack gap={0}> <Text size="sm">{label}</Text> {shortcut && ( <Text c="dimmed" size="xs"> {shortcut} </Text> )} </Stack> }`
- [L83](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L83) `ActionIcon {label}` `onClick {onClick}` `onMouseDown {(event) => event.preventDefault()}` `hover:!bg-background-secondary`
- [L103](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L103) `{actions.map(({ active, icon: Icon, label, onClick, shortcut }) => (`
- [L104](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L104) `EditorAction {label}` `onClick {onClick}`
- [L123](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L123) `Menu.Target`
- [L124](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L124) `Tooltip "Heading"`
- [L125](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L125) `ActionIcon "Heading"` `onMouseDown {(event) => event.preventDefault()}` `hover:!bg-background-secondary`
- [L144](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L144) `Menu.Item Heading` `onClick {() => editor.chain().focus().toggleHeading({ level }).run()}` `hover:!bg-background-secondary`
- [L176](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L176) `onClick: () => editor.chain().focus().toggleBold().run()`
- [L183](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L183) `onClick: () => editor.chain().focus().toggleItalic().run()`
- [L190](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L190) `onClick: () => editor.chain().focus().toggleStrike().run()`
- [L196](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L196) `onClick: () => editor.chain().focus().toggleCode().run()`
- [L208](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L208) `onClick: () => editor.chain().focus().toggleBulletList().run()`
- [L215](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L215) `onClick: () => editor.chain().focus().toggleOrderedList().run()`
- [L227](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L227) `onClick: () => editor.chain().focus().toggleBlockquote().run()`
- [L233](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L233) `onClick: () => editor.chain().focus().toggleCodeBlock().run()`
- [L256](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L256) `onClick: () => editor.chain().focus().setHorizontalRule().run()`
- [L269](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L269) `window.setTimeout`
- [L280](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L280) `Tooltip "Copy as Markdown"`
- [L281](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L281) `ActionIcon "Copy as Markdown"` `onClick {() => void copy()}` `onMouseDown {(event) => event.preventDefault()}` `hover:!bg-background hover:!text-foreground`
- [L333](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L333) `Tooltip "Markdown is supported"`
- [L334](../../../src/renderer/src/components/richTextEditor/EditorControls.tsx#L334) `span "Markdown is supported"` `tabIndex {0}` `cursor-help`

## RichTextEditor.tsx

[Open source](../../../src/renderer/src/components/richTextEditor/RichTextEditor.tsx)

- [L27](../../../src/renderer/src/components/richTextEditor/RichTextEditor.tsx#L27) `span` `pointer-events-none`
- [L60](../../../src/renderer/src/components/richTextEditor/RichTextEditor.tsx#L60) `Box` `focus-within:bg-background-secondary`

## SkillMenu.tsx

[Open source](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx)

- [L60](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L60) `const onKeyDown = (event: KeyboardEvent): void => {`
- [L80](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L80) `element.addEventListener 'keydown'`
- [L81](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L81) `return () => element.removeEventListener('keydown', onKeyDown, true)`
- [L103](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L103) `Button {skill.path}` `tabIndex {-1}` `onMouseDown {(event) => event.preventDefault()}` `onMouseMove {onHighlight}` `onClick {onSelect}` `hover:!bg-foreground/10`
- [L154](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L154) `SkillOption` `onHighlight {() => menu.setActiveName(skill.id)}` `onSelect {() => menu.select(skill)}`
- [L172](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L172) `Button Retry loading skills` `onMouseDown {(event) => event.preventDefault()}` `onClick {catalog.retry}` `hover:!bg-foreground/10`
- [L211](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L211) `Popover` `closeOnClickOutside {false}` `closeOnEscape {false}`
- [L225](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L225) `Popover.Target`
- [L228](../../../src/renderer/src/components/richTextEditor/SkillMenu.tsx#L228) `Popover.Dropdown`

## useConversationSkills.ts

[Open source](../../../src/renderer/src/components/richTextEditor/useConversationSkills.ts)

- [L35](../../../src/renderer/src/components/richTextEditor/useConversationSkills.ts#L35) `window.api.conversations.onSkills`
- [L46](../../../src/renderer/src/components/richTextEditor/useConversationSkills.ts#L46) `window.api.conversations .request action: 'listSkills'`

## useDescriptionEditor.ts

[Open source](../../../src/renderer/src/components/richTextEditor/useDescriptionEditor.ts)

- [L71](../../../src/renderer/src/components/richTextEditor/useDescriptionEditor.ts#L71) `onUpdate: ({ editor }) => { editorContent.current = editor.getHTML() onDescriptionChange(editorContent.current) }`
