import { z } from 'zod'
import {
  draftAttachmentSchema,
  type DraftAttachment
} from '../../../../../shared/draftAttachments.ts'
import type { TabControls } from '../../workbench/tabContext.tsx'
import { attachmentValueKey } from '../../workbench/workbenchStorage.ts'
import { byPosition, type AttachmentList, type ListedAttachment } from './AttachmentList.ts'

const storedSchema = z.array(draftAttachmentSchema.extend({ id: z.string() }))

/**
 * The files of a message that has no Conversation yet, which belong to one view. Its tab keeps only
 * the files whose contents are stored.
 */
export class TabAttachmentList implements AttachmentList {
  private readonly tab: Pick<TabControls, 'getValue' | 'setValue' | 'subscribeValues'> | null
  private readonly listeners = new Set<() => void>()
  private unfinished: ListedAttachment[] = []
  private finished: ListedAttachment[] = []
  private stored: unknown
  private listed: ListedAttachment[] = []

  constructor(tab: TabAttachmentList['tab']) {
    this.tab = tab
    this.update()
  }

  read = (): ListedAttachment[] => {
    if (this.tab && this.tab.getValue(attachmentValueKey) !== this.stored) this.update()
    return this.listed
  }

  subscribe = (listener: () => void): (() => void) => {
    const unsubscribe = this.tab?.subscribeValues(listener)
    this.listeners.add(listener)
    return () => {
      unsubscribe?.()
      this.listeners.delete(listener)
    }
  }

  set = (id: string, file: DraftAttachment): void => {
    const ready = file.status === 'ready'
    const change = (files: ListedAttachment[], add: boolean): ListedAttachment[] => [
      ...files.filter((item) => item.id !== id),
      ...(add ? [{ id, ...file }] : [])
    ]
    this.unfinished = change(this.unfinished, !ready)
    if (ready || this.finished.some((item) => item.id === id))
      this.store((files) => change(files, ready))
    this.update()
    this.notify()
  }

  take = (ids: string[]): Promise<string[]> => {
    const taken = this.read().flatMap(({ id }) => (ids.includes(id) ? [id] : []))
    if (!taken.length) return Promise.resolve([])
    const keep = (files: ListedAttachment[]): ListedAttachment[] =>
      files.filter(({ id }) => !ids.includes(id))
    this.unfinished = keep(this.unfinished)
    this.store(keep)
    this.update()
    this.notify()
    return Promise.resolve(taken)
  }

  flush = (): Promise<void> => Promise.resolve()

  private store(change: (files: ListedAttachment[]) => ListedAttachment[]): void {
    if (!this.tab) this.finished = change(this.finished)
    else
      this.tab.setValue(attachmentValueKey, (current: unknown) =>
        change(storedSchema.safeParse(current).data ?? [])
      )
  }

  private update(): void {
    if (this.tab) {
      this.stored = this.tab.getValue(attachmentValueKey)
      this.finished = storedSchema.safeParse(this.stored).data ?? []
    }
    this.listed = [...this.finished, ...this.unfinished].sort(byPosition)
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }
}
