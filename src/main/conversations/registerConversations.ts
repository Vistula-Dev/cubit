import type { AppServices } from '../AppServices.ts'
import {
  conversationEventSchema,
  conversationSkillsEventSchema,
  conversationStreamEventSchema
} from '../../shared/conversations.ts'
import { estimateDifficulty } from './difficultyEstimate.ts'
import { ConversationService } from './ConversationService.ts'

export async function registerConversations({
  ipc,
  persistence,
  projects,
  providers,
  settings,
  runs
}: Omit<AppServices, 'directory'>): Promise<ConversationService> {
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
    emit: (event) => ipc.broadcast('conversations:event', conversationEventSchema.parse(event)),
    emitStream: (event) =>
      ipc.broadcast('conversations:stream', conversationStreamEventSchema.parse(event)),
    emitSkills: (event) =>
      ipc.broadcast('conversations:skills', conversationSkillsEventSchema.parse(event))
  })
  await conversations.load()
  ipc.handle('conversations:request', (input) => conversations.request(input))
  return conversations
}
