import { markdownToHtml } from '../../components/richTextEditor/markdownToHtml'

export interface TaskContent {
  name: string
  description: string
}

/** Loaded through the lazy task-source view so Markdown conversion stays out of startup. */
export function taskEditorContent(content: TaskContent): TaskContent {
  return { ...content, description: markdownToHtml(content.description) }
}

export function sameTaskContent(left: TaskContent, right: TaskContent): boolean {
  return left.name === right.name && left.description === right.description
}
