import { Node } from '@tiptap/react'

export const ConversationSkillMention = Node.create({
  name: 'skillMention',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({
    name: { default: '' },
    id: { default: '' },
    scope: { default: '' },
    path: { default: '' }
  }),
  parseHTML: () => [
    {
      tag: 'span[data-skill]',
      getAttrs: (element) => ({
        name: element.dataset.skill,
        id: element.dataset.skillId,
        scope: element.dataset.skillScope,
        path: element.dataset.skillPath
      })
    }
  ],
  renderHTML: ({ node }) => [
    'span',
    {
      'data-skill': node.attrs.name,
      'data-skill-id': node.attrs.id,
      'data-skill-scope': node.attrs.scope,
      'data-skill-path': node.attrs.path,
      title: node.attrs.path,
      class:
        'rounded border border-foreground-secondary/30 bg-foreground/10 px-1 py-0.5 text-foreground'
    },
    `$${node.attrs.name} · ${node.attrs.scope}`
  ],
  renderText: ({ node }) => `$${node.attrs.name}@${node.attrs.id}`
})
