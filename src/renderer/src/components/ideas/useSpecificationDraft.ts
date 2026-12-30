import { useContext, useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import {
  specificationContentSchema,
  type Idea,
  type IdeaSource,
  type SpecificationContent,
  type SpecificationRevision
} from '../../../../shared/ideas/ideas'
import { projectStore } from '../workbench/entityStores'
import {
  specificationHasChanges,
  specificationTextChanged
} from '../../../../shared/ideas/specificationChanges'
import { TabContext, useTabGuard } from '../workbench/tabContext'
import { discardedRevisionNote, readSpecification, specificationChanges } from './ideaForms'
import {
  keptSpecificationSchema,
  specificationDraftKey,
  type KeptSpecification
} from './keptIdeaDrafts'
import type { IdeaState } from './useIdeas'
import {
  useSpecificationGeneration,
  type SpecificationGeneration
} from './useSpecificationGeneration'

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
  revision?: SpecificationRevision
  content?: SpecificationContent
  resetKey: number
  dirty: boolean
  editing: boolean
  markDirty: () => void
  toggleEdit: () => void
  reload: () => void
  save: () => Promise<string | null>
}

interface KeptSpecificationDraft {
  /** The draft that was kept when this view last closed. */
  initial: { revision: SpecificationRevision | undefined; content: SpecificationContent } | null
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
  return {
    initial,
    store: (draft) => tab?.setValue(key, draft),
    clear: () => tab?.setValue(key, undefined)
  }
}

/** The specification form: which revision it edits, whether it has changes, and saving them. */
export function useSpecificationDraft({
  idea,
  state,
  onDirty,
  onRevision,
  active,
  conversationId,
  conversations
}: SpecificationDraftProps): {
  form: React.RefObject<HTMLFormElement | null>
  draft: SpecificationDraftControls
} {
  const form = useRef<HTMLFormElement>(null)
  const changeFrame = useRef(0)
  const kept = useKeptSpecification(idea)
  const { initial } = kept
  const [revision, setRevision] = useState(() =>
    initial ? initial.revision : idea.revisions.at(-1)
  )
  const [resetKey, setResetKey] = useState(0)
  const [editing, setEditing] = useState(false)
  const [preview, setPreview] = useState<{ key: string; content: SpecificationContent } | null>(
    null
  )
  const [dirty, setDirty] = useState(!!initial)
  // A generated draft is also dirty, but may be replaced by a newer one.
  const [edited, setEdited] = useState(!!initial)
  const [initialProposal] = useState(
    () => initial && { id: 'kept', content: initial.content, discussionKey: null }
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
  const unsaved = dirty || pending
  const key = `${generated?.id ?? revision?.id ?? 'new'}:${resetKey}`
  const content = preview?.key === key ? preview.content : (generated?.content ?? revision?.content)
  useEffect(() => onRevision(revision?.id ?? null), [revision?.id, onRevision])
  useEffect(() => {
    onDirty(
      pending ||
        (dirty &&
          !!form.current &&
          specificationTextChanged(readSpecification(form.current, idea), revision))
    )
  }, [pending, dirty, idea, revision, onDirty, edited, generated])
  useEffect(() => () => cancelAnimationFrame(changeFrame.current), [])
  useEffect(() => {
    cancelAnimationFrame(changeFrame.current)
    if (pending || idea.archived || !content || !form.current) return
    // Wait for child controls (such as RequirementEditor) to commit their hidden fields.
    changeFrame.current = requestAnimationFrame(() => {
      if (!form.current) return
      setDirty(specificationHasChanges(readSpecification(form.current, idea), idea, revision))
    })
  }, [content, idea, revision, pending])
  const reset = (saved: SpecificationRevision | undefined): void => {
    setRevision(saved)
    clear()
    kept.clear()
    setDirty(false)
    setEdited(false)
  }
  const reload = (): void => {
    setResetKey((current) => current + 1)
    reset(idea.revisions.at(-1))
  }
  const keep = (): string | null => {
    if (!form.current) return 'Open the specification first.'
    kept.store({
      baseRevisionId: revision?.id ?? null,
      content: readSpecification(form.current, idea)
    })
    return null
  }
  const saveIssue = (): string | null =>
    pending
      ? 'Wait for the specification draft to finish.'
      : form.current &&
          specificationContentSchema.safeParse(readSpecification(form.current, idea)).success
        ? null
        : 'Complete the required specification fields.'
  const save = async (): Promise<string | null> => {
    if (pending) return 'Wait for the specification draft to finish.'
    if (!form.current?.reportValidity()) return 'Complete the required specification fields.'
    const updated = readSpecification(form.current, idea)
    if (!specificationHasChanges(updated, idea, revision)) {
      setDirty(false)
      setEdited(false)
      return null
    }
    const reply = await state.request({
      action: 'saveSpecification',
      ideaId: idea.id,
      baseRevisionId: revision?.id ?? null,
      content: updated
    })
    if (!reply)
      return 'The specification could not be saved. Reload and compare the current revision.'
    setEditing(false)
    reset(reply.revision)
    return null
  }
  useTabGuard(`specification:${idea.id}`, {
    dirty: unsaved,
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
      changes:
        pending || !form.current
          ? []
          : specificationChanges(readSpecification(form.current, idea), idea, revision),
      discardNote: pending
        ? 'A draft is still being generated. Discarding drops it.'
        : discardedRevisionNote('specification revision', idea.revisions.at(-1)?.number)
    }),
    save,
    saveIssue,
    keep: pending ? undefined : keep,
    discard: reload
  })
  return {
    form,
    draft: {
      ...generation,
      revision,
      content,
      resetKey,
      dirty,
      editing,
      save,
      markDirty: () => {
        setEdited(true)
        cancelAnimationFrame(changeFrame.current)
        // Child controls must commit their hidden fields before comparing the form.
        changeFrame.current = requestAnimationFrame(() => {
          if (!form.current) return
          const updated = readSpecification(form.current, idea)
          const changed = specificationHasChanges(updated, idea, revision)
          setEdited(specificationTextChanged(updated, revision))
          setDirty(changed)
          if (!changed) kept.clear()
        })
      },
      toggleEdit: () => {
        if (editing && form.current) {
          if (!form.current.reportValidity()) return
          setPreview({ key, content: readSpecification(form.current, idea) })
        }
        setEditing(!editing)
      },
      reload
    }
  }
}
