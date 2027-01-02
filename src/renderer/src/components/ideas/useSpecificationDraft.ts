import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import {
  specificationContentSchema,
  type Idea,
  type IdeaSource,
  type SpecificationRevision
} from '../../../../shared/ideas/ideas'
import {
  specificationHasChanges,
  specificationTextChanged
} from '../../../../shared/ideas/specificationChanges'
import {
  specificationDraftIsBlank,
  specificationProblems,
  withIdeaContext,
  type SpecificationDraft,
  type SpecificationProblem
} from '../../../../shared/ideas/specificationDraft'
import { projectStore } from '../workbench/entityStores'
import { TabContext, useTabGuard } from '../workbench/tabContext'
import { discardedRevisionNote, specificationChanges } from './ideaForms'
import {
  keptSpecificationSchema,
  specificationDraftKey,
  type KeptSpecification
} from './keptIdeaDrafts'
import { SpecificationDraftStore } from './SpecificationDraftStore'
import type { IdeaState } from './useIdeas'
import {
  useSpecificationGeneration,
  type SpecificationGeneration
} from './useSpecificationGeneration'

export type SpecificationView = 'structured' | 'document'

export interface SpecificationProps {
  active: boolean
  conversationId: string
  idea: Idea
  state: IdeaState
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}

export interface SpecificationDraftProps extends SpecificationProps {
  onDirty: (dirty: boolean) => void
  onRevision: (id: string | null) => void
}

export interface SpecificationDraftControls extends Omit<SpecificationGeneration, 'clear'> {
  store: SpecificationDraftStore
  revision?: SpecificationRevision
  /** What the document shows, as of the last pause in typing. Undefined while nothing is written. */
  content?: SpecificationDraft
  /** The discussions that the shown text was drafted from, if it was not only written by hand. */
  sourceConversationIds?: string[]
  dirty: boolean
  view: SpecificationView
  /** What the last refused save still misses. */
  problems: SpecificationProblem[]
  setView: (view: SpecificationView) => void
  reload: () => void
  save: () => Promise<string | null>
}

interface HeldDraft {
  key: string
  store: SpecificationDraftStore
}

/** The draft of one source. A new revision, generated draft or reload starts a new one. */
function useDraftStore(
  key: string,
  content: SpecificationDraft | undefined
): SpecificationDraftStore {
  const [held, setHeld] = useState<HeldDraft>(() => ({
    key,
    store: new SpecificationDraftStore(content)
  }))
  if (held.key === key) return held.store
  const next = { key, store: new SpecificationDraftStore(content) }
  setHeld(next)
  return next.store
}

interface KeptSpecificationDraft {
  /** The draft that was kept when this view last closed. */
  initial:
    | (Pick<KeptSpecification, 'content' | 'sourceConversationIds'> & {
        revision: SpecificationRevision | undefined
      })
    | null
  store: (draft: KeptSpecification) => void
  clear: () => void
}

function useKeptSpecification(idea: Idea): KeptSpecificationDraft {
  const tab = useContext(TabContext)
  const key = specificationDraftKey(idea.id)
  const [initial] = useState(() => {
    const { data } = keptSpecificationSchema.safeParse(tab?.getValue(key))
    if (!data) return null
    const revision = idea.revisions.find(({ id }) => id === data.baseRevisionId)
    return data.baseRevisionId && !revision ? null : { ...data, revision }
  })
  const setValue = tab?.setValue
  const clear = useCallback(() => setValue?.(key, undefined), [setValue, key])
  return { initial, store: (draft) => setValue?.(key, draft), clear }
}

/** The specification draft: which revision it edits, whether it has changes, and saving them. */
export function useSpecificationDraft({
  idea,
  state,
  onDirty,
  onRevision,
  active,
  conversationId,
  conversations
}: SpecificationDraftProps): SpecificationDraftControls {
  const kept = useKeptSpecification(idea)
  const { initial } = kept
  const [revision, setRevision] = useState(() =>
    initial ? initial.revision : idea.revisions.at(-1)
  )
  const [resetKey, setResetKey] = useState(0)
  const [view, setView] = useState<SpecificationView>('document')
  const [refused, setRefused] = useState<SpecificationDraftStore | null>(null)
  // A generated draft also has changes, but may be replaced by a newer one until it is edited.
  const [edited, setEdited] = useState(!!initial)
  const [initialProposal] = useState(
    () =>
      initial && {
        id: 'kept',
        content: initial.content,
        discussionKey: null,
        sourceConversationIds: initial.sourceConversationIds
      }
  )
  const { clear, ...generation } = useSpecificationGeneration({
    active,
    idea,
    conversations,
    conversationId,
    revision,
    edited,
    initial: initialProposal
  })
  const { generated, pending } = generation
  const { sourceConversationIds } = generated ?? revision ?? {}
  const store = useDraftStore(
    `${generated?.id ?? revision?.id ?? 'new'}:${resetKey}`,
    generated?.content ?? revision?.content
  )
  const settled = useSyncExternalStore(store.subscribe, store.getSettled)
  const typing = useSyncExternalStore(store.subscribe, store.isTyping)
  const current = withIdeaContext(settled, idea)
  const textChanged = specificationTextChanged(current, revision)
  // A restored draft counts as edited, so that generation does not replace it.
  const restored = !!generated && generated.discussionKey === null
  const nowEdited = typing || (settled === store.initial ? restored : textChanged)
  // Generation needs this before the draft is known, so it is state that follows the draft.
  if (edited !== nowEdited) setEdited(nowEdited)
  const dirty = nowEdited || (!idea.archived && specificationHasChanges(current, idea, revision))
  useEffect(() => onRevision(revision?.id ?? null), [revision?.id, onRevision])
  const textDirty = pending || (dirty && (typing || textChanged))
  useEffect(() => onDirty(textDirty), [textDirty, onDirty])
  // Edits undone by hand leave nothing to restore.
  const undone = settled !== store.initial && !dirty
  const { clear: clearKept } = kept
  useEffect(() => {
    if (undone) clearKept()
  }, [undone, clearKept])

  const reset = (saved: SpecificationRevision | undefined): void => {
    setRevision(saved)
    setResetKey((key) => key + 1)
    clear()
    clearKept()
  }
  const reload = (): void => reset(idea.revisions.at(-1))
  const keep = (): string | null => {
    store.settle()
    kept.store({
      baseRevisionId: revision?.id ?? null,
      content: store.getValue(),
      sourceConversationIds
    })
    return null
  }
  const saveIssue = (): string | null => {
    if (pending) return 'Wait for the specification draft to finish.'
    const content = withIdeaContext(store.getValue(), idea)
    return specificationContentSchema.safeParse(content).success
      ? null
      : 'Complete the required specification fields.'
  }
  const save = async (): Promise<string | null> => {
    if (pending) return 'Wait for the specification draft to finish.'
    store.settle()
    const updated = withIdeaContext(store.getValue(), idea)
    if (!specificationHasChanges(updated, idea, revision)) return null
    const content = specificationContentSchema.safeParse(updated)
    if (!content.success) {
      setRefused(store)
      const missing = specificationProblems(updated).map(({ message }) => message)
      return `The specification is not complete. ${missing.join('. ')}.`
    }
    const reply = await state.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: revision?.id ?? null,
      content: content.data,
      sourceConversationIds
    })
    if (!reply)
      return 'The specification could not be saved. Reload and compare the current revision.'
    setView('document')
    reset(reply.revision)
    return null
  }
  useTabGuard(`specification:${idea.id}`, {
    dirty: dirty || pending,
    transferError: pending
      ? 'Wait for specification generation before opening a floating window.'
      : dirty
        ? 'Save or discard the specification draft before opening a floating window.'
        : undefined,
    describe: () => ({
      id: `specification:${idea.id}`,
      name: idea.title,
      type: 'Specification',
      project: projectStore.get(idea.projectId ?? '')?.name,
      changes: pending
        ? []
        : specificationChanges(withIdeaContext(store.getValue(), idea), idea, revision),
      discardNote: pending
        ? 'A draft is still being generated. Discarding drops it.'
        : discardedRevisionNote('specification revision', idea.revisions.at(-1)?.number)
    }),
    save,
    saveIssue,
    keep: pending ? undefined : keep,
    discard: reload
  })
  const shown = dirty || !revision ? current : revision.content
  return {
    ...generation,
    store,
    revision,
    content: specificationDraftIsBlank(shown) ? undefined : shown,
    sourceConversationIds,
    dirty,
    view,
    problems: refused === store ? specificationProblems(current) : [],
    setView: (next) => {
      store.settle()
      setView(next)
    },
    save,
    reload
  }
}
