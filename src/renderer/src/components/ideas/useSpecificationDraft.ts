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
import type { AwaitingText } from '../../../../shared/ideas/specificationOutline'
import { projectStore } from '../workbench/entityStores'
import { TabContext, useTabGuard } from '../workbench/tabContext'
import { discardedRevisionNote, specificationChanges } from './ideaForms'
import {
  keptSpecificationSchema,
  specificationDraftKey,
  type KeptSpecification
} from './keptIdeaDrafts'
import { SpecificationDraftStore } from './SpecificationDraftStore'
import { useAwaitingTexts } from './useAwaitingTexts'
import type { IdeaState } from './useIdeas'
import {
  discussionKeyOf,
  useSpecificationGeneration,
  type SpecificationGeneration
} from './useSpecificationGeneration'

export type SpecificationView = 'structured' | 'document'

export interface SpecificationProps {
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

/** What an unsaved draft started from, other than a revision. */
interface SpecificationProposal {
  id: string
  content: SpecificationDraft
  /** The discussion that a generated draft was made from. Null for a draft made without AI. */
  discussionKey: string | null
}

export interface SpecificationDraftControls extends SpecificationGeneration {
  store: SpecificationDraftStore
  /** Whether there is a draft or a revision to show. */
  started: boolean
  discussionChanged: boolean
  /** Texts of the draft that fit no section. They stay when a revision is saved. */
  awaiting: AwaitingText[]
  setAwaiting: (awaiting: AwaitingText[]) => void
  revision?: SpecificationRevision
  /** What the document shows, as of the last pause in typing. Undefined while nothing is written. */
  content?: SpecificationDraft
  dirty: boolean
  view: SpecificationView
  /** What the last refused save still misses. */
  problems: SpecificationProblem[]
  setView: (view: SpecificationView) => void
  /** Starts a draft of an Idea that has neither a draft nor a revision. */
  begin: (content: SpecificationDraft, awaiting: AwaitingText[], view: SpecificationView) => void
  reload: () => void
  save: () => Promise<string | null>
}

interface HeldDraft {
  key: string
  store: SpecificationDraftStore
}

/** The draft of one source. A new revision, proposal or reload starts a new one. */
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
  initial: { revision: SpecificationRevision | undefined; content: SpecificationDraft } | null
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
    return data.baseRevisionId && !revision ? null : { revision, content: data.content }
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
  conversationId,
  conversations
}: SpecificationDraftProps): SpecificationDraftControls {
  const kept = useKeptSpecification(idea)
  const { initial } = kept
  const latest = idea.revisions.at(-1)
  const [revision, setRevision] = useState(() => (initial ? initial.revision : latest))
  const [proposal, setProposal] = useState<SpecificationProposal | null>(
    () => initial && { id: 'kept', content: initial.content, discussionKey: null }
  )
  const [resetKey, setResetKey] = useState(0)
  const [view, setView] = useState<SpecificationView>('document')
  const [refused, setRefused] = useState<SpecificationDraftStore | null>(null)
  const awaiting = useAwaitingTexts(idea)
  const propose = (content: SpecificationDraft, discussionKey: string | null): void =>
    setProposal({ id: crypto.randomUUID(), content, discussionKey })
  const { clearError, ...generation } = useSpecificationGeneration({
    idea,
    conversations,
    conversationId,
    baseRevisionId: revision?.id ?? null,
    onGenerated: (content, discussionKey) => {
      // Texts that wait beside a revision still do. Others are left over from a lost draft.
      if (!revision) void awaiting.clear()
      propose(content, discussionKey)
    }
  })
  const { pending } = generation
  // Another view saved the first revision while this one had nothing to lose.
  if (!revision && !proposal && !pending && latest) setRevision(latest)
  const store = useDraftStore(
    `${proposal?.id ?? revision?.id ?? 'new'}:${resetKey}`,
    proposal?.content ?? revision?.content
  )
  const settled = useSyncExternalStore(store.subscribe, store.getSettled)
  const typing = useSyncExternalStore(store.subscribe, store.isTyping)
  const current = withIdeaContext(settled, idea)
  const textChanged = specificationTextChanged(current, revision)
  // An untouched revision is unchanged, even if the Idea has withdrawn records that it links to.
  const nowEdited = typing || (textChanged && (!!proposal || settled !== store.initial))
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
    setProposal(null)
    setResetKey((key) => key + 1)
    clearError()
    clearKept()
  }
  const reload = (): void => {
    if (!revision) void awaiting.clear()
    reset(latest)
  }
  const keep = (): string | null => {
    store.settle()
    kept.store({ baseRevisionId: revision?.id ?? null, content: store.getValue() })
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
      content: content.data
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
  const discussionKey = proposal?.discussionKey ?? null
  const started = !!revision || !!proposal
  return {
    ...generation,
    store,
    started,
    discussionChanged: discussionKey !== null && discussionKey !== discussionKeyOf(conversations),
    awaiting: started ? awaiting.value : [],
    setAwaiting: awaiting.setValue,
    revision,
    content: specificationDraftIsBlank(shown) ? undefined : shown,
    dirty,
    view,
    problems: refused === store ? specificationProblems(current) : [],
    setView: (next) => {
      store.settle()
      setView(next)
    },
    begin: (content, texts, nextView) => {
      clearError()
      if (texts.length) awaiting.setValue(texts)
      else void awaiting.clear()
      propose(content, null)
      setView(nextView)
    },
    save,
    reload
  }
}
