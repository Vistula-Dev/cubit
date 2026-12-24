import { markdownToHtml } from '../../components/richTextEditor/markdownToHtml'

export interface TaskContent {
  name: string
  description: string
}

export function taskEditorContent(content: TaskContent): TaskContent {
  return { ...content, description: markdownToHtml(content.description) }
}

export function sameTaskContent(left: TaskContent, right: TaskContent): boolean {
  return left.name === right.name && left.description === right.description
}
