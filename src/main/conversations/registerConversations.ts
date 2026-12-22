import {
  conversationEventSchema,
  conversationReplySchema,
  conversationSkillsEventSchema
} from '../../shared/conversations.ts'
import { requestedAction } from '../../shared/actionReply.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ProjectService } from '../projects/ProjectService.ts'
import type { ProviderManager } from '../providers/ProviderManager.ts'
import type { SettingsStore } from '../settings/SettingsStore.ts'
import type { AgentRunSlot } from '../AgentRunSlot.ts'
import { estimateDifficulty } from './difficultyEstimate.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { ConversationService } from './ConversationService.ts'

export async function registerConversations(
  ipc: TrustedIpc,
  persistence: PersistenceService,
  projects: ProjectService,
  providers: ProviderManager,
  settings: SettingsStore,
  runs: AgentRunSlot
): Promise<ConversationService> {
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
    estimateDifficulty: (input, signal) =>
      estimateDifficulty(
        (target, cwd, signal) => providers.connectReadOnly(target, cwd, signal),
        input,
        signal
      ),
    claimRun: (runId) => runs.claim(runId),
    releaseRun: (runId) => runs.release(runId),
    emit: (event) => ipc.broadcast('conversations:event', conversationEventSchema.parse(event)),
    emitSkills: (event) =>
      ipc.broadcast('conversations:skills', conversationSkillsEventSchema.parse(event))
  })
  await conversations.load()
  ipc.handle('conversations:request', async (input) =>
    conversationReplySchema(requestedAction(input)).parse(await conversations.request(input))
  )
  return conversations
}
