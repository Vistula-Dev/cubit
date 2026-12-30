import type { ConversationDependencies } from '../../src/main/conversations/ConversationDependencies.ts'
import { ConversationService } from '../../src/main/conversations/ConversationService.ts'

type RequiredDependencies = 'persistence' | 'executionDirectory' | 'connect'

/** Creates a service whose unspecified collaborators are inert, or refuse to be used. */
export function createConversationService(
  dependencies: Pick<ConversationDependencies, RequiredDependencies> &
    Partial<ConversationDependencies>
): ConversationService {
  const workItemDirectory =
    dependencies.workItemDirectory ??
    (async () => {
      throw new Error('Work Item Workspace is unavailable.')
    })
  const targets = dependencies.targets ?? (() => [])
  return new ConversationService({
    workItemDirectory,
    locateWorkItemDirectory: workItemDirectory,
    prepareWorkItemDirectory: workItemDirectory,
    prepareWorkItemForExecution: async () => {},
    targets,
    defaultTarget: () => {
      const target = targets()[0]
      return target
        ? { providerId: target.providerId, modelId: target.modelId, effort: target.defaultEffort }
        : null
    },
    preferredTarget: () => null,
    removeAgentCredits: () => true,
    estimateDifficulty: async () => {
      throw new Error('Difficulty estimation is unavailable.')
    },
    claimRun: () => {},
    releaseRun: () => {},
    describeRun: () => {},
    activeWorkChanged: () => {},
    emit: () => {},
    emitStream: () => {},
    emitSkills: () => {},
    ...dependencies
  })
}
