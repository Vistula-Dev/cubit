import { z } from 'zod'

export const permissionDecisionSchema = z.enum(['allowOnce', 'allowForRun', 'deny'])
export type PermissionDecision = z.infer<typeof permissionDecisionSchema>

export const permissionOperationKindSchema = z.enum([
  'command',
  'fileChange',
  'readOutsideWorkspace',
  'tool'
])
export type PermissionOperationKind = z.infer<typeof permissionOperationKindSchema>

export const permissionOperationPathSchema = z
  .object({
    path: z.string().min(1).max(10_000),
    outsideWorkspace: z.boolean()
  })
  .strict()
export type PermissionOperationPath = z.infer<typeof permissionOperationPathSchema>

export const permissionProposedChangeSchema = z
  .object({
    activityId: z.uuid().nullable().optional(),
    diff: z.string().max(1_000_000).optional()
  })
  .strict()
export type PermissionProposedChange = z.infer<typeof permissionProposedChangeSchema>

export const permissionOperationSchema = z
  .object({
    kind: permissionOperationKindSchema,
    command: z.string().min(1).max(100_000).optional(),
    directory: z.string().min(1).max(4096).optional(),
    paths: z.array(permissionOperationPathSchema).max(1000).optional(),
    toolName: z.string().min(1).max(500).optional(),
    proposedChange: permissionProposedChangeSchema.optional(),
    explanation: z.string().min(1).max(10_000).optional()
  })
  .strict()
export type PermissionOperation = z.infer<typeof permissionOperationSchema>

const decisionLabels: Record<PermissionDecision, string> = {
  allowOnce: 'Allowed once',
  allowForRun: 'Allowed for Run',
  deny: 'Denied'
}

/** Human-readable label for a recorded permission decision. */
export function permissionDecisionLabel(decision: PermissionDecision): string {
  return decisionLabels[decision]
}

/** Title shown on a permission request card, derived from the operation rather than agent prose. */
export function permissionOperationTitle(
  operation: Pick<PermissionOperation, 'kind' | 'toolName'>
): string {
  switch (operation.kind) {
    case 'command':
      return 'Run command'
    case 'fileChange':
      return 'Change files'
    case 'readOutsideWorkspace':
      return 'Read outside the working directory'
    case 'tool':
      return operation.toolName?.trim() || 'Permission requested'
  }
}

/** Whether Cubit has real details of the operation itself, independent of the agent's explanation. */
export function hasPermissionOperationDetails(operation: PermissionOperation): boolean {
  switch (operation.kind) {
    case 'command':
      return Boolean(operation.command?.trim())
    case 'fileChange':
      return Boolean(operation.paths?.length)
    case 'readOutsideWorkspace':
      return Boolean(operation.paths?.length || operation.command?.trim())
    case 'tool':
      return Boolean(
        operation.toolName?.trim() || operation.paths?.length || operation.command?.trim()
      )
  }
}

/** Single-line summary of the operation for compact surfaces such as Attention entries. */
export function permissionOperationSummary(operation: PermissionOperation): string | undefined {
  return (
    operation.command?.trim() ||
    (operation.paths?.length ? operation.paths.map(({ path }) => path).join(', ') : undefined) ||
    operation.toolName?.trim() ||
    operation.explanation?.trim() ||
    undefined
  )
}
