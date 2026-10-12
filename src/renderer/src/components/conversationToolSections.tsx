import type { Conversation } from '../../../shared/conversations'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import type { WorkItem } from '../models/WorkItem'
import { getCurrentWorkItemTimeline } from '../../../shared/workItemTimeline'
import { WorkItemTerminal } from '../views/TerminalView'
import { WorkspaceBrowser } from './WorkspaceBrowser'
import { PullRequestPanel, AgentsPanel } from './ConversationTools'
import type { SupportingPanelSection } from './supportingPanelContext'
import type { WorkspaceScope } from './WorkspaceFiles'

export function conversationToolSections({
  scope,
  conversation,
  workItem,
  runs
}: {
  scope?: WorkspaceScope
  conversation?: Conversation
  workItem?: WorkItem
  runs: AgentRunSnapshot[]
}): SupportingPanelSection[] {
  const terminalAvailable =
    workItem &&
    ['implementation_complete', 'checks_failed'].includes(workItem.lifecycleState) &&
    getCurrentWorkItemTimeline(workItem.timeline).at(-1)?.type === 'checks_complete'
  return [
    { id: 'browser', title: 'Browser', initial: false, content: <WorkspaceBrowser /> },
    {
      id: 'terminal',
      title: 'Terminal',
      initial: false,
      disabledReason: terminalAvailable
        ? undefined
        : 'Available for a linked task after implementation checks finish.',
      content: workItem ? <WorkItemTerminal workItem={workItem} /> : null
    },
    {
      id: 'pull-request',
      title: 'Pull request',
      initial: false,
      disabledReason: scope ? undefined : 'Choose a project first.',
      content: scope ? <PullRequestPanel scope={scope} /> : null
    },
    {
      id: 'agents',
      title: 'Agents',
      initial: false,
      disabledReason: conversation ? undefined : 'Open a conversation first.',
      content: <AgentsPanel conversation={conversation} runs={runs} />
    }
  ]
}
