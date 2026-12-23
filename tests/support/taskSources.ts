import type { ClickUpService } from '../../src/main/integrations/clickup/ClickUpService.ts'

/** Reads the tracker again. A failed refresh rejects, so a test cannot overlook it. */
export async function refreshTasks(
  service: ClickUpService,
  scope: { projectId?: string; workItemId?: string } = {}
): Promise<void> {
  const reply = await service.request({ action: 'refresh', ...scope })
  if (!reply.ok) throw new Error(reply.error)
}
