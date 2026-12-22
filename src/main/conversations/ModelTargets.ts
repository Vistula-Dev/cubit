import type { AvailableModelTarget, ConversationModelTarget } from '../../shared/conversations.ts'
import { UserFacingError } from '../UserFacingError.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'

type TargetDependencies = Pick<
  ConversationDependencies,
  'targets' | 'defaultTarget' | 'preferredTarget'
>

/** The Model Targets a Conversation may use now. */
export class ModelTargets {
  private readonly dependencies: TargetDependencies

  constructor(dependencies: TargetDependencies) {
    this.dependencies = dependencies
  }

  get default(): ConversationModelTarget | null {
    return this.dependencies.defaultTarget()
  }

  get commitMessages(): ConversationModelTarget | null {
    return this.dependencies.preferredTarget('git.commitMessageTarget')
  }

  /** The preferred target for discussing Ideas, unless it is unavailable. */
  get discussion(): ConversationModelTarget | null {
    const preferred = this.dependencies.preferredTarget('ideas.discussionTarget')
    return preferred && this.find(preferred) ? preferred : this.default
  }

  find(target: ConversationModelTarget): AvailableModelTarget | undefined {
    return this.dependencies
      .targets()
      .find(
        ({ providerId, modelId }) => providerId === target.providerId && modelId === target.modelId
      )
  }

  require(
    target: ConversationModelTarget,
    unavailable = 'Choose an available Model Target.'
  ): AvailableModelTarget {
    const available = this.find(target)
    if (!available) throw new UserFacingError(unavailable)
    if (target.effort && !available.efforts?.includes(target.effort))
      throw new UserFacingError('Choose a supported reasoning effort.')
    return available
  }
}
