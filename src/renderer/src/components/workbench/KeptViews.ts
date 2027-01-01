import { z } from 'zod'
import {
  serializeDraftValue,
  type Draft,
  type DraftKind,
  type DraftSummary,
  type DraftsAPI,
  type JsonValue
} from '../../../../shared/drafts.ts'
import {
  contentKey,
  type TabContent,
  type WorkbenchSession,
  type WorkbenchTab
} from '../../models/workbenchTabs.ts'
import { attachmentValueKey } from './workbenchStorage.ts'

const valuesSchema = z.record(z.string(), z.unknown())
const keptViewSchema = z.object({
  values: valuesSchema,
  innerView: z
    .object({ direction: z.enum(['horizontal', 'vertical']), values: valuesSchema })
    .optional()
})
export type KeptView = z.infer<typeof keptViewSchema>

const draftKinds: Partial<Record<TabContent['kind'], DraftKind>> = {
  conversation: 'message',
  idea: 'idea',
  projectEditor: 'project',
  workItem: 'trackerEdit'
}

const storageError =
  'The drafts could not be stored. Check the available disk space, then try again.'

const viewPrefix = 'view:'

export function isKeptView({ key }: DraftSummary): boolean {
  return key.startsWith(viewPrefix)
}

function keyPrefix(content: TabContent): string {
  return `${viewPrefix}${contentKey(content)}|`
}

function viewKey({ id, content }: Pick<WorkbenchTab, 'id' | 'content'>): string {
  return `${keyPrefix(content)}${id}`
}

function toDraft({ id, content, values, innerView }: WorkbenchTab, title: string): Draft | null {
  const value = { values, ...(innerView && { innerView }) }
  if (serializeDraftValue(value) === null) return null
  const attachmentIds = [values, innerView?.values ?? {}]
    .flatMap((view) => view[attachmentValueKey] ?? [])
    .filter((item) => typeof item === 'string')
  return {
    key: viewKey({ id, content }),
    kind: draftKinds[content.kind] ?? 'form',
    title: title.slice(0, 500),
    ...(content.kind === 'conversation' &&
      content.entityId && { conversationId: content.entityId }),
    ...(attachmentIds.length && { attachmentIds }),
    value: value as JsonValue,
    baseRevision: null,
    updatedAt: new Date().toISOString()
  }
}

/** Gives a newly opened tab the drafts of a kept view. */
export function showKeptView(
  session: WorkbenchSession,
  id: string,
  view: KeptView
): WorkbenchSession {
  return {
    ...session,
    tabs: session.tabs.map((tab) => (tab.id === id ? { ...tab, ...view, temporary: false } : tab))
  }
}

export interface ClosingView {
  tab: WorkbenchTab
  title: string
}

interface StoredView {
  view: KeptView
  updatedAt: string
}

/**
 * Views closed with unfinished work. The main process stores them for whichever window opens them,
 * and every window holds a copy so that opening a tab does not wait.
 */
export class KeptViews {
  private readonly api: DraftsAPI
  private readonly views = new Map<string, StoredView>()

  constructor(api: DraftsAPI) {
    this.api = api
  }

  connect = (): (() => void) => {
    const disconnect = this.api.onChanged(({ drafts }) => void this.load(drafts))
    void this.api
      .request({ action: 'list' })
      .then((reply) => (reply.ok ? this.load(reply.drafts) : undefined))
      .catch(() => undefined)
    return disconnect
  }

  /**
   * The stored view for a new tab, or for reopening the tab that was closed with this ID. Another
   * view of the same record can stand in for it, except for a new Conversation, because each of
   * those is a different one.
   */
  find(content: TabContent, closedId?: string): { key: string; view: KeptView } | undefined {
    const prefix = keyPrefix(content)
    const unrelated = !!closedId && content.kind === 'conversation' && !content.entityId
    const matches = [...this.views]
      .filter(([key]) => key.startsWith(prefix))
      .sort(([, first], [, second]) => second.updatedAt.localeCompare(first.updatedAt))
    const match =
      matches.find(([key]) => key === `${prefix}${closedId}`) ??
      (unrelated ? undefined : matches[0])
    return match && { key: match[0], view: match[1].view }
  }

  /**
   * Stores every view or none, and returns why it failed. Typing can continue meanwhile and would
   * be lost when the views close, so views that changed are stored again.
   */
  async keep(read: () => ClosingView[]): Promise<string | null> {
    const stored = new Set<string>()
    let views = read()
    let changed = true
    while (changed) {
      const error = await this.store(views, stored)
      const latest = error ? [] : read()
      const current = new Set(latest.map(({ tab }) => viewKey(tab)))
      for (const key of stored) if (!current.has(key)) await this.remove(key)
      if (error) return error
      changed = latest.some(({ tab }, index) => tab !== views[index]?.tab)
      views = latest
    }
    return null
  }

  private async store(views: ClosingView[], stored: Set<string>): Promise<string | null> {
    for (const { tab, title } of views) {
      const draft = toDraft(tab, title)
      if (!draft) return 'A draft is too large to keep. Shorten it or keep its tab open.'
      const reply = await this.api
        .request({ action: 'save', draft })
        .catch(() => ({ ok: false as const, error: storageError }))
      if (!reply.ok) return reply.error
      stored.add(draft.key)
      this.add(draft)
    }
    return null
  }

  /** Deletes the stored views of tabs that stay open after all. */
  async forget(tabs: WorkbenchTab[]): Promise<void> {
    await Promise.all(tabs.map((tab) => this.remove(viewKey(tab))))
  }

  async remove(key: string): Promise<void> {
    this.views.delete(key)
    await this.api.request({ action: 'remove', key }).catch(() => undefined)
  }

  private add({ key, value, updatedAt }: Draft): void {
    const { data } = keptViewSchema.safeParse(value)
    if (data) this.views.set(key, { view: data, updatedAt })
  }

  private async load(drafts: DraftSummary[]): Promise<void> {
    const current = new Map(drafts.map(({ key, updatedAt }) => [key, updatedAt]))
    for (const key of this.views.keys()) if (!current.has(key)) this.views.delete(key)
    const missing = drafts.filter(
      (draft) => isKeptView(draft) && this.views.get(draft.key)?.updatedAt !== draft.updatedAt
    )
    await Promise.all(
      missing.map(async ({ key }) => {
        const reply = await this.api.request({ action: 'read', key }).catch(() => null)
        if (reply?.ok && reply.draft) this.add(reply.draft)
      })
    )
  }
}
