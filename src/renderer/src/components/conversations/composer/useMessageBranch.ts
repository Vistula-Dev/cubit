import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import {
  isConversationTurnActive,
  type ConversationGitContext,
  type ConversationTurn
} from '../../../../../shared/conversations'
import { useTabValue } from '../../workbench/tabContext'
import { sharedDraft } from '../../workbench/useSharedDraft'

const choiceSchema = z.object({ branch: z.string(), chosenAt: z.iso.datetime() }).strict()
type BranchChoice = z.infer<typeof choiceSchema>

const savedChoiceSchema = choiceSchema.nullable()
const branchField = 'branch'
const unchanging = (): (() => void) => () => {}

export interface MessageBranch {
  context: ConversationGitContext | null
  /** The branch the message will run on. */
  branch: string | null
  select: (branch: string | null) => void
  /** Reads Git again. */
  reload: () => void
  /** The selected branch when Cubit does not own it and the message may change files there. */
  unowned: string | null
}

/** The stored choice. All views of an existing Conversation share it. */
function useBranchChoice(
  conversationId: string | undefined
): [BranchChoice | null, (choice: BranchChoice | null) => void] {
  const [own, setOwn] = useTabValue('message-branch', savedChoiceSchema, null)
  const draft = conversationId ? sharedDraft({ kind: 'message', id: conversationId }) : null
  const shared = useSyncExternalStore(draft?.subscribe ?? unchanging, () =>
    draft?.read(branchField)
  )
  useEffect(() => {
    if (!draft || !own) return
    if (draft.read(branchField) === undefined) draft.setValue(branchField, own, null)
    setOwn(null)
  }, [draft, own, setOwn])
  const setShared = useCallback(
    (choice: BranchChoice | null) => draft?.setValue(branchField, choice, null),
    [draft]
  )
  return draft ? [choiceSchema.safeParse(shared).data ?? null, setShared] : [own, setOwn]
}

/** A choice holds until a Turn that began after it ends. A Turn that failed leaves it in place. */
function isSpent({ chosenAt }: BranchChoice, turns: ConversationTurn[]): boolean {
  return turns.some(
    (turn) =>
      turn.createdAt > chosenAt && turn.status !== 'failed' && !isConversationTurnActive(turn)
  )
}

/** The branch choice of the message being written. Git is read again after every Turn. */
export function useMessageBranch({
  conversationId,
  turns,
  projectId,
  workItemId,
  active,
  writable
}: {
  conversationId: string | undefined
  turns: ConversationTurn[]
  projectId: string | undefined
  workItemId: string | null
  active: boolean
  writable: boolean
}): MessageBranch {
  const [context, setContext] = useState<ConversationGitContext | null>(null)
  const [choice, setChoice] = useBranchChoice(conversationId)
  const spent = !!choice && isSpent(choice, turns)
  useEffect(() => {
    if (spent) setChoice(null)
  }, [spent, setChoice])
  const select = useCallback(
    (branch: string | null) =>
      setChoice(branch ? { branch, chosenAt: new Date().toISOString() } : null),
    [setChoice]
  )
  const read = useCallback(async (): Promise<ConversationGitContext | null> => {
    if (!projectId) return null
    const reply = await window.api.conversations.request({
      action: 'gitContext',
      projectId,
      workItemId
    })
    return reply.ok ? reply.gitContext : null
  }, [projectId, workItemId])
  useEffect(() => {
    if (active) return
    let cancelled = false
    void read().then((latest) => {
      if (!cancelled && latest) setContext(latest)
    })
    return () => {
      cancelled = true
    }
  }, [active, read])
  const reload = (): void => {
    void read().then((latest) => {
      if (latest) setContext(latest)
    })
  }
  const selected = spent ? null : choice?.branch
  const branch = (selected ?? (writable ? context?.primaryBranch : context?.currentBranch)) || null
  const known = context?.branches.find(({ name }) => name === branch)
  return {
    context,
    branch,
    select,
    reload,
    unowned: writable && known && !known.owned ? known.name : null
  }
}
