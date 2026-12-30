import type { RepositoryRecovery } from '../../shared/projects.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** A failed creation that can go on in the folder that exists by now. */
export class RepositoryRecoveryError extends UserFacingError {
  readonly recovery: RepositoryRecovery

  constructor(message: string, recovery: RepositoryRecovery, options?: ErrorOptions) {
    super(message, options)
    this.recovery = recovery
  }
}
