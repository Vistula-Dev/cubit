import { useCallback, useEffect, useState } from 'react'
import { z } from 'zod'
import type { ConversationGitContext } from '../../../../../shared/conversations'
import { useTabValue } from '../../workbench/tabContext'

const savedBranchSchema = z.string().nullable()

export interface MessageBranch {
  context: ConversationGitContext | null
  /** The branch the message will run on. */
  branch: string | null
  select: (branch: string | null) => void
  /** Reads Git again and stays on a branch that was checked out outside Cubit. */
  follow: (branch: string) => void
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
      if (cancelled || !latest) return
      setContext(latest)
      select(null)
    })
    return () => {
      cancelled = true
    }
  }, [active, read, select])
  const follow = (branch: string): void => {
    select(branch || null)
    void read().then((latest) => {
      if (latest) setContext(latest)
    })
  }
  const branch = (selected ?? (writable ? context?.primaryBranch : context?.currentBranch)) || null
  const known = context?.branches.find(({ name }) => name === branch)
  return {
    context,
    branch,
    select,
    follow,
    unowned: writable && known && !known.owned ? known.name : null
  }
}
