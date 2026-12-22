import type { Conversation } from '../../../../shared/conversations'
import { WorkspaceBrowser } from '../workspaceTools/WorkspaceBrowser'
import { AgentsPanel } from './AgentsPanel'
import { GitHubPullRequestPanel } from '../../integrations/github/GitHubWorkItem'
import type { SupportingPanelSection } from '../workbench/supportingPanelContext'
import type { WorkspaceScope } from '../workspaceTools/useWorkspaceQuery'

export function conversationToolSections({
  scope,
  conversation
}: {
  scope?: WorkspaceScope
  conversation?: Conversation
}): SupportingPanelSection[] {
  return [
    { id: 'browser', title: 'Browser', initial: false, content: <WorkspaceBrowser /> },
    {
      id: 'pull-request',
      title: 'GitHub Pull Request',
      initial: false,
      disabledReason: scope ? undefined : 'Choose a project first.',
      content: scope ? <GitHubPullRequestPanel scope={scope} /> : null
    },
    {
      id: 'agents',
      title: 'Agents',
      initial: false,
      disabledReason: conversation ? undefined : 'Open a conversation first.',
      content: <AgentsPanel conversation={conversation} />
    }
  ]
}
