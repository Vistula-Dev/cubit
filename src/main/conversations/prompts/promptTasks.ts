/** The opening words of each generated prompt. Test runtimes recognise a request by them. */
export const promptTasks = {
  breakdown: 'Draft an end-to-end Idea task breakdown',
  commitMessage: 'Generate a Git commit message',
  discoveries: 'Extract Idea discoveries',
  implementation: 'Implement the approved Implementation Plan',
  projectDefaults: 'Suggest Project creation defaults',
  review: 'Perform the compliance and fulfillment checks',
  reviewChanges: 'Generate an implementation change prompt',
  specification: 'Draft an Idea specification'
} as const
