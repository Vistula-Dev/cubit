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

function keyPrefix(content: TabContent): string {
  return `${viewPrefix}${contentKey(content)}|`
}

function toDraft({ id, content, values, innerView }: WorkbenchTab, title: string): Draft | null {
  const value = { values, ...(innerView && { innerView }) }
  if (serializeDraftValue(value) === null) return null
  const attachmentIds = [values, innerView?.values ?? {}]
    .flatMap((view) => view[attachmentValueKey] ?? [])
    .filter((item) => typeof item === 'string')
  return {
    key: `${keyPrefix(content)}${id}`,
    kind: draftKinds[content.kind] ?? 'form',
    title: title.slice(0, 500),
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

  /** The stored view for a new tab, preferring the one that was closed with this tab ID. */
  find(content: TabContent, tabId?: string): { key: string; view: KeptView } | undefined {
    const prefix = keyPrefix(content)
    const matches = [...this.views]
      .filter(([key]) => key.startsWith(prefix))
      .sort(([, first], [, second]) => second.updatedAt.localeCompare(first.updatedAt))
    const match = matches.find(([key]) => key === `${prefix}${tabId}`) ?? matches[0]
    return match && { key: match[0], view: match[1].view }
  }

  /** Stores every view or none, and returns why it failed. */
  async keep(tabs: { tab: WorkbenchTab; title: string }[]): Promise<string | null> {
    const stored: string[] = []
    let error: string | null = null
    for (const { tab, title } of tabs) {
      const draft = toDraft(tab, title)
      if (!draft) error = 'A draft is too large to keep. Shorten it or keep its tab open.'
      else {
        const reply = await this.api
          .request({ action: 'save', draft })
          .catch(() => ({ ok: false as const, error: storageError }))
        if (reply.ok) {
          stored.push(draft.key)
          this.add(draft)
        } else error = reply.error
      }
      if (error) break
    }
    if (error) await Promise.all(stored.map((key) => this.remove(key)))
    return error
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
      ({ key, updatedAt }) =>
        key.startsWith(viewPrefix) && this.views.get(key)?.updatedAt !== updatedAt
    )
    await Promise.all(
      missing.map(async ({ key }) => {
        const reply = await this.api.request({ action: 'read', key }).catch(() => null)
        if (reply?.ok && reply.draft) this.add(reply.draft)
      })
    )
  }
}
