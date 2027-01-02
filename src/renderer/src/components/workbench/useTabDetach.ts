import { useMemo, useState } from 'react'
import type { TabGuards } from './useTabGuards'
import type { useWorkbenchSession } from './useWorkbenchSession'
import { transferFailure, transferTabs, type TabTransferRequest } from './transferTabs'

/** Tabs on their way to another window, or ones that could not get there. */
export interface TabTransfer extends TabTransferRequest {
  id: string
  error: string | null
  controller: AbortController
}

export interface TabDetach {
  detach: (ids: string[], copy?: boolean, position?: { x: number; y: number }) => void
  returnToMain: (ids: string[]) => void
  transfers: TabTransfer[]
  /** The tabs that must stay in place until their transfer ends. */
  transferring: ReadonlySet<string>
  /** Cancels a running transfer, or dismisses a failed one. */
  endTransfer: (transfer: TabTransfer) => void
  retryTransfer: (transfer: TabTransfer) => void
}

/** Moves or copies tabs between windows. */
export function useTabDetach({
  getSession,
  setSession,
  guards,
  onError
}: Pick<ReturnType<typeof useWorkbenchSession>, 'getSession' | 'setSession'> & {
  guards: TabGuards
  onError: (error: string | null) => void
}): TabDetach {
  const [transfers, setTransfers] = useState<TabTransfer[]>([])
  const transferring = useMemo(
    () => new Set(transfers.filter(({ error }) => !error).flatMap(({ ids }) => ids)),
    [transfers]
  )
  const remove = (id: string): void =>
    setTransfers((current) => current.filter((transfer) => transfer.id !== id))
  const start = ({ ids: requested, copy, position, toMain }: TabTransferRequest): void => {
    if (guards.isWaiting() || requested.some((id) => transferring.has(id))) return
    const source = getSession().tabs.filter((tab) => requested.includes(tab.id))
    if (!source.length) return
    const issue = guards.transferError(source)
    if (issue) return onError(issue)
    onError(null)
    const ids = source.map(({ id }) => id)
    const transfer: TabTransfer = {
      id: crypto.randomUUID(),
      ids,
      copy,
      position,
      toMain,
      error: null,
      controller: new AbortController()
    }
    const { signal } = transfer.controller
    setTransfers((current) => [...current, transfer])
    void transferTabs(
      transfer,
      { getSession, setSession, transferError: guards.transferError },
      signal,
      () => remove(transfer.id)
    ).catch((error: unknown) => {
      if (signal.aborted) return
      setTransfers((current) => [
        ...current.filter(({ id }) => id !== transfer.id),
        { ...transfer, error: transferFailure(error) }
      ])
    })
  }
  return {
    detach: (ids, copy = false, position) => start({ ids, copy, position }),
    returnToMain: (ids) => start({ ids, copy: false, toMain: true }),
    transfers,
    transferring,
    endTransfer: ({ id, controller }) => {
      controller.abort()
      remove(id)
    },
    retryTransfer: ({ id, ids, copy, position, toMain }) => {
      remove(id)
      start({ ids, copy, position, toMain })
    }
  }
}
