import type { IdeaSource } from '../../../shared/ideas'

export const ideaButtonClass = '!bg-foreground !text-background disabled:!opacity-50'
export const ideaInputClasses = {
  input: '!bg-background !text-foreground !border-foreground-secondary/40',
  label: '!text-foreground'
}

export function sourceKey(source: IdeaSource): string {
  return `${source.conversationId}/${source.turnId}/${source.messageId}`
}

export function readSources(data: FormData, name: string): IdeaSource[] {
  return String(data.get(name) ?? '')
    .split(',')
    .filter(Boolean)
    .map((key) => {
      const [conversationId, turnId, messageId] = key.split('/')
      return { conversationId, turnId, messageId }
    })
}
