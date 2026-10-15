import type { Conversation } from '../../../shared/conversations'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import { WorkspaceBrowser } from './WorkspaceBrowser'
import { PullRequestPanel, AgentsPanel } from './ConversationTools'
import type { SupportingPanelSection } from './supportingPanelContext'
import type { WorkspaceScope } from './WorkspaceFiles'

export function conversationToolSections({
  scope,
  conversation,
  runs
}: {
  scope?: WorkspaceScope
  conversation?: Conversation
  runs: AgentRunSnapshot[]
}): SupportingPanelSection[] {
  return [
    { id: 'browser', title: 'Browser', initial: false, content: <WorkspaceBrowser /> },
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
