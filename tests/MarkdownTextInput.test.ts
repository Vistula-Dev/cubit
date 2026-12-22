import { strict as assert } from 'node:assert'
import test from 'node:test'
import { getSchema } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { handleMarkdownTextInput } from '../src/renderer/src/components/workItems/MarkdownTextInput.ts'

function insertText(view: EditorView, from: number, to: number, text: string): boolean | void {
  return handleMarkdownTextInput.call(undefined!, view, from, to, text, () =>
    view.state.tr.insertText(text, from, to)
  )
}

function createView(content: string): { state: EditorState; view: EditorView } {
  const schema = getSchema([StarterKit])
  let state = EditorState.create({
    doc: schema.node('doc', undefined, [schema.node('paragraph', undefined, schema.text(content))]),
    schema
  })
  return {
    get state() {
      return state
    },
    view: {
      get state() {
        return state
      },
      dispatch(transaction) {
        state = state.apply(transaction)
      }
    } as EditorView
  }
}

test('formats completed and pre-wrapped Markdown marks without joining paragraphs', () => {
  const completed = createView('**bold*')
  const completedPosition = completed.state.doc.content.size - 1

  assert.equal(insertText(completed.view, completedPosition, completedPosition, '*'), true)
  assert.equal(completed.state.doc.textContent, 'bold')
  assert.equal(completed.state.doc.firstChild?.firstChild?.marks[0]?.type.name, 'bold')

  const wrapped = createView('****')
  const wrappedPosition = 3

  assert.equal(insertText(wrapped.view, wrappedPosition, wrappedPosition, 'text'), true)
  assert.equal(wrapped.state.doc.textContent, 'text')
  assert.equal(wrapped.state.doc.firstChild?.firstChild?.marks[0]?.type.name, 'bold')
})

test('supports triple and underscore Markdown marks', () => {
  const combined = createView('***both**')
  const combinedPosition = combined.state.doc.content.size - 1

  assert.equal(insertText(combined.view, combinedPosition, combinedPosition, '*'), true)
  assert.deepEqual(
    combined.state.doc.firstChild?.firstChild?.marks.map(({ type }) => type.name),
    ['bold', 'italic']
  )

  const underscore = createView('__bold_')
  const underscorePosition = underscore.state.doc.content.size - 1

  assert.equal(insertText(underscore.view, underscorePosition, underscorePosition, '_'), true)
  assert.equal(underscore.state.doc.firstChild?.firstChild?.marks[0]?.type.name, 'bold')
})

test('supports inline code and code blocks with backticks', () => {
  const inlineCode = createView('`code')
  const inlineCodePosition = inlineCode.state.doc.content.size - 1

  assert.equal(insertText(inlineCode.view, inlineCodePosition, inlineCodePosition, '`'), true)
  assert.equal(inlineCode.state.doc.firstChild?.firstChild?.marks[0]?.type.name, 'code')

  const codeBlock = createView('``')
  const codeBlockPosition = codeBlock.state.doc.content.size - 1

  assert.equal(insertText(codeBlock.view, codeBlockPosition, codeBlockPosition, '`'), true)
  assert.equal(codeBlock.state.doc.firstChild?.type.name, 'codeBlock')
  assert.equal(codeBlock.state.doc.textContent, '')
})
