import type { DraftDescription, TabGuard } from './tabContext'

/** What happens to a draft when its tabs close. Open takes the tabs out of the close. */
export type DraftChoice = 'save' | 'keep' | 'discard' | 'open' | 'upload'
export type DraftChoices = Partial<Record<string, DraftChoice>>

export interface GuardedTab {
  tabId: string
  /** Identifies the guard within its tab. */
  key: string
  guard: TabGuard
}

export interface CloseDraft {
  key: string
  /** Every closing tab that shows the draft. */
  tabIds: string[]
  description: DraftDescription
  choices: DraftChoice[]
  /** Why the draft cannot be saved yet. */
  saveIssue: string | null
  guard: TabGuard
}

export interface CloseDraftGroup {
  type: DraftDescription['type']
  drafts: CloseDraft[]
}

export interface CloseOutcome {
  /** Tabs that stay open. */
  open: ReadonlySet<string>
  /** Tabs whose view was stored with its drafts. */
  kept: ReadonlySet<string>
}

export const closeEverything: CloseOutcome = { open: new Set(), kept: new Set() }

export interface KeptTab {
  tabId: string
  title: string
}

export interface CloseResult {
  error: string | null
  /** Drafts already saved, uploaded or discarded, which another attempt must leave out. */
  settled: string[]
  outcome: CloseOutcome
}

/** Whether saving stores edits to an existing record of this computer, and nothing else. */
export function savesLocally(guard: TabGuard): boolean {
  return !!guard.save && !guard.uploadTo && !guard.creates
}

function describeDraft({ tabId, key, guard }: GuardedTab): CloseDraft {
  const description = guard.describe()
  const saveIssue = (savesLocally(guard) && guard.saveIssue?.()) || null
  return {
    key: description.shared ? description.id : `${tabId}:${key}`,
    tabIds: [tabId],
    description,
    choices: [
      ...(savesLocally(guard) && !saveIssue ? (['save'] as const) : []),
      ...(guard.keep ? (['keep'] as const) : []),
      'discard',
      'open',
      ...(guard.uploadTo ? (['upload'] as const) : [])
    ],
    saveIssue,
    guard
  }
}

/** Lists each draft once, however many of the tabs show it. */
export function collectCloseDrafts(guarded: GuardedTab[]): CloseDraft[] {
  const drafts = new Map<string, CloseDraft>()
  for (const entry of guarded) {
    const draft = describeDraft(entry)
    const listed = drafts.get(draft.key)
    if (listed) listed.tabIds.push(entry.tabId)
    else drafts.set(draft.key, draft)
  }
  return [...drafts.values()]
}

export function groupCloseDrafts(drafts: CloseDraft[]): CloseDraftGroup[] {
  const types = [...new Set(drafts.map(({ description }) => description.type))]
  return types.map((type) => ({
    type,
    drafts: drafts.filter(({ description }) => description.type === type)
  }))
}

/** Saves what is complete and keeps the rest. Work that can do neither stays open. */
export function localSaveChoices(drafts: CloseDraft[]): DraftChoices {
  return Object.fromEntries(
    drafts.map(({ key, choices }) => [
      key,
      (['save', 'keep'] as const).find((choice) => choices.includes(choice)) ?? 'open'
    ])
  )
}

export function countChoices(
  drafts: CloseDraft[],
  choices: DraftChoices
): Record<DraftChoice | 'undecided', number> {
  const counts = { save: 0, keep: 0, discard: 0, upload: 0, open: 0, undecided: 0 }
  for (const { key } of drafts) counts[choices[key] ?? 'undecided']++
  return counts
}

/** A new Specification revision refuses the breakdown of the previous one, so that goes first. */
function savingOrder({ description }: CloseDraft): number {
  return description.type === 'Task breakdown' ? 0 : 1
}

function failure({ name, type }: DraftDescription, issue: string): string {
  return `${name || type}: ${issue}`
}

async function runDraftAction(
  description: DraftDescription,
  action: TabGuard['keep'] | TabGuard['discard']
): Promise<string | null> {
  try {
    const issue = await action?.()
    return issue ? failure(description, issue) : null
  } catch {
    return failure(description, 'Could not save changes.')
  }
}

/** Save independent local edits even if another draft fails validation or storage. */
export async function saveLocalDrafts(drafts: CloseDraft[]): Promise<string | null> {
  const skipped: string[] = []
  for (const draft of drafts.toSorted((a, b) => savingOrder(a) - savingOrder(b))) {
    const { guard, description, saveIssue } = draft
    const issue =
      draft.choices.includes('save') && guard.save
        ? await runDraftAction(description, guard.save)
        : saveIssue
          ? failure(description, saveIssue)
          : description.name || description.type
    if (!issue) continue
    // A new Specification revision rebuilds the breakdown editor.
    if (description.type === 'Task breakdown') await runDraftAction(description, guard.keep)
    skipped.push(issue)
  }
  return skipped.length ? 'Not saved: ' + skipped.join(' · ') : null
}

/** Applies the choices and stops at the first failure, before discarding what it can. */
export async function applyCloseChoices(
  drafts: CloseDraft[],
  choices: DraftChoices,
  keepViews: (tabs: KeptTab[]) => Promise<string | null>
): Promise<CloseResult> {
  const chosen = (choice: DraftChoice): CloseDraft[] =>
    drafts.filter(({ key }) => choices[key] === choice)
  const open = new Set(chosen('open').flatMap(({ tabIds }) => tabIds))
  // The main process already owns a shared draft, so only the other ones need their view stored.
  const toStore = new Map(
    chosen('keep')
      .filter(({ description }) => !description.shared)
      .flatMap(({ tabIds, description }) => tabIds.map((id) => [id, description.name] as const))
      .filter(([id]) => !open.has(id))
  )
  const settled: string[] = []
  const result = (error: string | null): CloseResult => ({
    error,
    settled,
    outcome: { open, kept: new Set(toStore.keys()) }
  })
  const run = async (
    { description, key }: CloseDraft,
    action: TabGuard['keep'] | TabGuard['discard'],
    settles: boolean
  ): Promise<string | null> => {
    const error = await runDraftAction(description, action)
    if (error) return error
    if (settles) settled.push(key)
    return null
  }
  const discard = async (drafts: CloseDraft[]): Promise<string | null> => {
    for (const draft of drafts) {
      const error = await run(draft, draft.guard.discard, true)
      if (error) return error
    }
    return null
  }
  for (const draft of chosen('keep')) {
    const error = await run(draft, draft.guard.keep, false)
    if (error) return result(error)
  }
  // Saving a Specification below can rebuild the editor of a breakdown that stays open.
  for (const draft of chosen('open')) await run(draft, draft.guard.keep, false)
  const saves = chosen('save').sort((first, second) => savingOrder(first) - savingOrder(second))
  for (const draft of [...saves, ...chosen('upload')]) {
    const error = await run(draft, draft.guard.save, true)
    if (error) return result(error)
  }
  // A stored view must not hold discarded edits. The other discards wait until nothing can fail.
  const inStoredView = ({ tabIds }: CloseDraft): boolean => tabIds.some((id) => toStore.has(id))
  const refused = await discard(chosen('discard').filter(inStoredView))
  if (refused) return result(refused)
  if (toStore.size) {
    const error = await keepViews([...toStore].map(([tabId, title]) => ({ tabId, title })))
    if (error) return result(error)
  }
  return result(await discard(chosen('discard').filter((draft) => !inStoredView(draft))))
}
