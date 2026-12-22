import { useEffect, useState } from 'react'
import { z } from 'zod'
import type { ConversationGitContext } from '../../../../../shared/conversations'
import { useTabValue } from '../../workspace/tabContext'

const savedBranchSchema = z.string().nullable()

export interface MessageBranch {
  context: ConversationGitContext | null
  /** The branch the message will run on. */
  branch: string | null
  select: (branch: string | null) => void
  /** The selected branch when Cubit does not own it and the message may change files there. */
  unowned: string | null
}

/** The branch choice of the message being written, read again after every Turn. */
export function useMessageBranch({
  projectId,
  workItemId,
  active,
  writable
}: {
  projectId: string | undefined
  workItemId: string | null
  active: boolean
  writable: boolean
}): MessageBranch {
  const [context, setContext] = useState<ConversationGitContext | null>(null)
  const [selected, select] = useTabValue('message-branch', savedBranchSchema, null)
  useEffect(() => {
    if (!projectId || active) return
    let cancelled = false
    void window.api.conversations
      .request({ action: 'gitContext', projectId, workItemId })
      .then((reply) => {
        if (cancelled || !reply.ok) return
        setContext(reply.gitContext)
        select(null)
      })
    return () => {
      cancelled = true
    }
  }, [active, projectId, workItemId, select])
  const branch = (selected ?? (writable ? context?.primaryBranch : context?.currentBranch)) || null
  const known = context?.branches.find(({ name }) => name === branch)
  return { context, branch, select, unowned: writable && known && !known.owned ? known.name : null }
}
