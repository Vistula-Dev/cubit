import type { AppServices } from '../AppServices.ts'
import type { ConnectRuntime } from '../providers/RuntimeConnection.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import { ConversationSubscriptions } from './ConversationSubscriptions.ts'
import { estimateDifficulty } from './difficultyEstimate.ts'
import { runRestrictedPrompt } from './runRestrictedPrompt.ts'
import { ConversationService } from './ConversationService.ts'

export async function registerConversations(
  {
    ipc,
    persistence,
    projects,
    providers,
    settings,
    runs,
    activeWork
  }: Omit<AppServices, 'directory'>,
  onChanged?: () => void,
  openPullRequest?: ConversationDependencies['openPullRequest'],
  verifyPullRequestConnection?: (projectId: string) => Promise<void>
): Promise<ConversationService> {
  const subscriptions = new ConversationSubscriptions(ipc)
  const connect: ConnectRuntime = (target, signal) => providers.connectConversation(target, signal)
  const conversations = new ConversationService({
    persistence,
    executionDirectory: (projectId) => projects.executionDirectory(projectId),
    workItemDirectory: (workItemId) => projects.workspaces.directory(workItemId),
    locateWorkItemDirectory: (workItemId) => projects.workspaces.locate(workItemId),
    prepareWorkItemDirectory: (workItemId, target) =>
      projects.workspaces.prepare(
        workItemId,
        target &&
          ((request) =>
            runRestrictedPrompt({
              ...request,
              target,
              connect,
              subject: 'Branch name generation'
            }))
      ),
    prepareWorkItemForExecution: (workItemId) =>
      projects.workspaces.prepareForExecution(workItemId),
    connect,
    targets: () => providers.conversationTargets(),
    defaultTarget: () => providers.defaultConversationTarget(),
    preferredTarget: (key) => settings.snapshot().settings[key],
    removeAgentCredits: () => settings.snapshot().settings['git.removeAgentCredits'],
    estimateDifficulty: (input, signal) =>
      estimateDifficulty(
        (target, cwd, signal) => providers.connectReadOnly(target, cwd, signal),
        input,
        signal
      ),
    claimRun: (runId) => runs.claim(runId),
    releaseRun: (runId) => runs.release(runId),
    describeRun: (runId, read) => runs.describe(runId, read),
    activeWorkChanged: () => activeWork.changed(),
    emit: (event) => {
      subscriptions.emit(event)
      onChanged?.()
    },
    emitStream: (event) => subscriptions.stream(event),
    emitSkills: (event) => ipc.broadcast('conversations:skills', event),
    emitPublicationChanged: () => ipc.broadcast('integrations:github-changed'),
    openPullRequest,
    verifyPullRequestConnection
  })
  await conversations.load()
  activeWork.addSource(() => conversations.activeWork())
  ipc.handle('conversations:request', (input) => conversations.request(input))
  return conversations
}
