import type { Editor } from '@tiptap/react'

type Schema = Editor['schema']
type Mark = ReturnType<Schema['mark']>
type EditorProps = Editor['options']['editorProps']

const markdownMarks = [
  { delimiter: '***', marks: ['bold', 'italic'], pattern: /(?:^|\s)(\*\*\*([^*]+)\*\*\*)$/ },
  { delimiter: '___', marks: ['bold', 'italic'], pattern: /(?:^|\s)(___([^_]+)___)$/ },
  { delimiter: '**', marks: ['bold'], pattern: /(?:^|\s)(\*\*([^*]+)\*\*)$/ },
  { delimiter: '__', marks: ['bold'], pattern: /(?:^|\s)(__([^_]+)__)$/ },
  { delimiter: '*', marks: ['italic'], pattern: /(?:^|\s)(\*([^*]+)\*)$/ },
  { delimiter: '_', marks: ['italic'], pattern: /(?:^|\s)(_([^_]+)_)$/ },
  { delimiter: '~~', marks: ['strike'], pattern: /(?:^|\s)(~~([^~]+)~~)$/ },
  { delimiter: '`', marks: ['code'], pattern: /(?:^|\s)(`([^`]+)`)$/ }
]

function createMarks(schema: Schema, names: string[]): Mark[] | undefined {
  const marks = names.map((name) => schema.marks[name]).filter((mark) => Boolean(mark))
  if (marks.length !== names.length) return undefined
  return marks.map((mark) => mark.create())
}

export const handleMarkdownTextInput: NonNullable<EditorProps['handleTextInput']> = (
  view,
  from,
  to,
  text
) => {
  const { doc, schema } = view.state
  const $from = doc.resolve(from)
  const before = $from.parent.textBetween(0, $from.parentOffset)
  const after = $from.parent.textBetween($from.parentOffset, $from.parent.content.size)
  const codeBlock = schema.nodes.codeBlock

  if (text === '`' && before === '``' && !after && codeBlock) {
    view.dispatch(
      view.state.tr.setBlockType($from.before(), $from.after(), codeBlock).delete(from - 2, to)
    )
    return true
  }

  const wrappedMark = markdownMarks.find(
    ({ delimiter }) => before.endsWith(delimiter) && after.startsWith(delimiter)
  )

  if (wrappedMark) {
    const marks = createMarks(schema, wrappedMark.marks)
    if (!marks) return false
    view.dispatch(
      view.state.tr.replaceWith(
        from - wrappedMark.delimiter.length,
        to + wrappedMark.delimiter.length,
        schema.text(text, marks)
      )
    )
    return true
  }

  const input = `${before}${text}`
  const markdownMark = markdownMarks.find(({ pattern }) => pattern.test(input))
  if (!markdownMark) return false

  const [, markdown, content] = input.match(markdownMark.pattern)!
  const marks = createMarks(schema, markdownMark.marks)
  if (!marks) return false
  view.dispatch(
    view.state.tr.replaceWith(
      from - (markdown.length - text.length),
      to,
      schema.text(content, marks)
    )
  )
  return true
}
