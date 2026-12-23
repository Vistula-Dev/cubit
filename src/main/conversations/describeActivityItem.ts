import { conversationTextMax, type ConversationActivity } from '../../shared/conversations.ts'
import type { RuntimeActivityItem } from '../providers/runtimeMessages.ts'

export type ActivityDescription = Pick<
  ConversationActivity,
  'type' | 'status' | 'title' | 'detail' | 'exitCode'
>

/** Words a runtime item for the user. `progress` is what a running tool reported so far. */
export function describeActivityItem(
  item: RuntimeActivityItem,
  completed: boolean,
  progress: string | undefined
): ActivityDescription {
  switch (item.type) {
    case 'commandExecution':
      return {
        type: 'command',
        status: item.status,
        title: item.command,
        detail: item.aggregatedOutput ?? '',
        ...(item.exitCode !== undefined ? { exitCode: item.exitCode } : {})
      }
    case 'fileChange':
      return {
        type: 'fileChange',
        status: item.status,
        title: 'File change',
        detail: item.changes
          .map(({ path, kind, diff }) => `${path} (${kind.type})${diff ? `\n${diff}` : ''}`)
          .join('\n')
      }
    case 'reasoning':
      return {
        type: 'reasoning',
        status: completed ? 'completed' : 'inProgress',
        title: 'Reasoning summary',
        detail: item.summary.join('\n')
      }
    case 'mcpToolCall': {
      const detail = item.error?.message ?? stringifyDetail(item.result ?? item.arguments)
      return {
        type: 'tool',
        status: item.status,
        title: `${item.server}: ${item.tool}`,
        detail: progress ? `${progress}\n${detail}` : detail
      }
    }
    default:
      return {
        type: 'tool',
        status: item.status,
        title: item.tool,
        detail: stringifyDetail(item.contentItems ?? item.arguments)
      }
  }
}

export function stringifyDetail(value: unknown): string {
  return value === undefined ? '' : JSON.stringify(value, null, 2).slice(0, conversationTextMax)
}
