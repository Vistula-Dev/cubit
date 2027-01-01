import type { UnkeptPart, UnkeptParts } from '../../workbench/tabContext.tsx'
import type { AttachmentSaveState } from './AttachmentPersistence.ts'
import type { AttachmentQueue, QueuedAttachment } from './AttachmentQueue.ts'

/** Lists the files that closing the message now would lose, and how to recover each of them. */
export function listUnkeptFiles(
  items: QueuedAttachment[],
  { saving, failed }: AttachmentSaveState,
  queue: Pick<AttachmentQueue, 'retry' | 'remove'>,
  retryStoring: () => void
): UnkeptPart[] {
  return items.flatMap(({ id, file: { name }, status }) => {
    const part = { id, name, remove: () => queue.remove(id) }
    if (status === 'reading') return [{ ...part, issue: `${name} is still being read.` }]
    if (status === 'failed')
      return [{ ...part, issue: `${name} could not be read.`, retry: () => queue.retry(id) }]
    if (saving.includes(id)) return [{ ...part, issue: `${name} is still being stored.` }]
    if (failed.includes(id))
      return [
        {
          ...part,
          issue: `${name} could not be stored. Free some disk space, then retry.`,
          retry: retryStoring
        }
      ]
    return []
  })
}

/** Holds the list outside React, because a close dialog follows it from another part of the app. */
export class UnkeptFiles implements UnkeptParts {
  private parts: UnkeptPart[] = []
  private readonly listeners = new Set<() => void>()

  getSnapshot = (): UnkeptPart[] => this.parts

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  set(parts: UnkeptPart[]): void {
    if (!parts.length && !this.parts.length) return
    this.parts = parts
    for (const listener of this.listeners) listener()
  }
}
