import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { z } from 'zod'

export const runtimeSandboxSchema = z.enum(['read-only', 'workspace-write', 'danger-full-access'])
export type RuntimeSandbox = z.infer<typeof runtimeSandboxSchema>

export const runtimeThreadParamsSchema = z.object({
  cwd: z.string().min(1).max(4096),
  sandbox: runtimeSandboxSchema.optional(),
  model: z.string().min(1).max(200).optional(),
  developerInstructions: z.string().max(200_000).optional()
})

export const runtimeInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), url: z.string() }),
  z.object({
    type: z.literal('skill'),
    name: z.string().min(1).max(200),
    path: z.string().max(4096).optional()
  }),
  z.object({ type: z.literal('audio') }).passthrough()
])

export const runtimeTurnParamsSchema = z.object({
  threadId: z.string().min(1).max(200),
  input: z.array(runtimeInputSchema).max(1000),
  model: z.string().min(1).max(200).optional(),
  effort: z.string().min(1).max(100).optional(),
  sandboxPolicy: z
    .object({ type: z.enum(['readOnly', 'workspaceWrite', 'dangerFullAccess']) })
    .optional(),
  outputSchema: z.record(z.string(), z.unknown()).optional()
})

export const runtimeThreadIdSchema = z.object({ threadId: z.string().min(1).max(200) })
export const runtimeInterruptSchema = runtimeThreadIdSchema.extend({
  turnId: z.string().min(1).max(200)
})
export const runtimeSkillsParamsSchema = z.object({
  cwds: z.array(z.string().min(1).max(4096)).max(100)
})

export function resolveRuntimeSandbox(
  policy: z.infer<typeof runtimeTurnParamsSchema>['sandboxPolicy'],
  fallback: RuntimeSandbox
): RuntimeSandbox {
  if (policy?.type === 'readOnly') return 'read-only'
  if (policy?.type === 'workspaceWrite') return 'workspace-write'
  if (policy?.type === 'dangerFullAccess') return 'danger-full-access'
  return fallback
}

/** The real location of a path, following links in the part of it that already exists. */
function realLocation(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : join(realLocation(parent), basename(path))
  }
}

export function isInsideWorkspace(cwd: string, targetPath: string): boolean {
  const fromRoot = relative(realLocation(resolve(cwd)), realLocation(resolve(cwd, targetPath)))
  return fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot)
}
