import type { WorkItemData } from '../../shared/projects.ts'
import type { AppServices } from '../AppServices.ts'
import { ConversationSubscriptions } from './ConversationSubscriptions.ts'
import { estimateDifficulty } from './difficultyEstimate.ts'
import { ConversationService } from './ConversationService.ts'

export async function registerConversations(
  { ipc, persistence, projects, providers, settings, runs }: Omit<AppServices, 'directory'>,
  onChanged?: () => void,
  hasPullRequestConflict?: (item: WorkItemData) => Promise<boolean>
): Promise<ConversationService> {
  const subscriptions = new ConversationSubscriptions(ipc)
  const conversations = new ConversationService({
    persistence,
    executionDirectory: (projectId) => projects.executionDirectory(projectId),
    workItemDirectory: (workItemId) => projects.workspaces.directory(workItemId),
    prepareWorkItemDirectory: (workItemId) => projects.workspaces.prepare(workItemId),
    prepareWorkItemForExecution: (workItemId) =>
      projects.workspaces.prepareForExecution(workItemId),
    connect: (target, signal) => providers.connectConversation(target, signal),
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
    emit: (event) => {
      subscriptions.emit(event)
      onChanged?.()
    },
    emitStream: (event) => subscriptions.stream(event),
    emitSkills: (event) => ipc.broadcast('conversations:skills', event),
    emitPublicationChanged: () => ipc.broadcast('integrations:github-changed'),
    hasPullRequestConflict
  })
  await conversations.load()
  ipc.handle('conversations:request', (input) => conversations.request(input))
  return conversations
}
