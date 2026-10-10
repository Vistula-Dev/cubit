import { Node } from '@tiptap/core'

export const ConversationSkillMention = Node.create({
  name: 'skillMention',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ name: { default: '' } }),
  parseHTML: () => [
    { tag: 'span[data-skill]', getAttrs: (element) => ({ name: element.dataset.skill }) }
  ],
  renderHTML: ({ node }) => [
    'span',
    {
      'data-skill': node.attrs.name,
      class:
        'rounded border border-foreground-secondary/30 bg-foreground/10 px-1 py-0.5 text-foreground'
    },
    `$${node.attrs.name}`
  ],
  renderText: ({ node }) => `$${node.attrs.name}`
})
