import type { Project } from '../../shared/projects.ts'

/** Returns the explicit Project delivery choice, without inferring one from its remotes. */
export function projectDelivery(project: Project): Project['delivery'] {
  return project.delivery
}
