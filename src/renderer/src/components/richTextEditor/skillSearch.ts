import type { Editor } from '@tiptap/react'
import type { ConversationSkill } from '../../../../shared/conversations'

export interface SkillTrigger {
  from: number
  to: number
  query: string
}

export function skillTrigger(editor: Editor): SkillTrigger | null {
  const { $from, from, empty } = editor.state.selection
  if (!empty || editor.isActive('codeBlock') || editor.isActive('code')) return null
  const prefix = $from.parent.textBetween(0, $from.parentOffset, undefined, '\uFFFC')
  const token = prefix.match(/(?:^|\s)(\$[\w:-]*|\/(?:skill:)?[\w:-]*)$/)?.[1]
  return token
    ? { from: from - token.length, to: from, query: token.replace(/^(?:\$|\/skill:|\/)/, '') }
    : null
}

export function searchSkills(skills: ConversationSkill[], query: string): ConversationSkill[] {
  const needle = query.toLowerCase()
  return skills
    .filter(({ name, description, scope, path }) =>
      `${name} ${description} ${scope} ${path}`.toLowerCase().includes(needle)
    )
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(needle)) -
          Number(a.name.toLowerCase().startsWith(needle)) || a.name.localeCompare(b.name)
    )
}
