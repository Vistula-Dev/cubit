import {
  activeTabId,
  pruneWorkbench,
  workbenchGroups,
  type WorkbenchSession,
  type WorkbenchTab
} from '../../models/workbenchTabs'
import { floatingWindowState } from '../../models/windowState'
import type { ViewTransferReply } from '../../../../shared/workbenchWindows'
import type { TabGuards } from './useTabGuards'
import { returnTabs } from './workbenchActions'
import {
  deleteWorkbenchSession,
  saveWorkbenchSession,
  type useWorkbenchSession
} from './useWorkbenchSession'

export interface TabTransferRequest {
  ids: string[]
  toMain?: boolean
  copy: boolean
  /** Where on the screen to open the new window. */
  position?: { x: number; y: number }
}

export type TransferSource = Pick<
  ReturnType<typeof useWorkbenchSession>,
  'getSession' | 'setSession'
> &
  Pick<TabGuards, 'transferError'>

/** A failure whose message was written for the user. */
class TransferError extends Error {}

export function transferFailure(error: unknown): string {
  return error instanceof TransferError ? error.message : 'The views could not be saved.'
}

function transferIdOf(reply: ViewTransferReply): string {
  if (!reply.ok) throw new TransferError(reply.error)
  return reply.transferId
}

/** The tab to show first: the one that was active among those that leave. */
function activeAmong(session: WorkbenchSession, ids: string[]): string {
  const candidates = [
    activeTabId(session),
    ...workbenchGroups(session.layout).map(({ activeId }) => activeId)
  ]
  return candidates.find((id) => id !== null && ids.includes(id)) ?? ids[0]
}

function removeTabs(session: WorkbenchSession, ids: string[]): WorkbenchSession {
  return pruneWorkbench({ ...session, tabs: session.tabs.filter(({ id }) => !ids.includes(id)) })
}

/**
 * Transfers tabs to a new floating window or the main window. Moved originals leave only once that window shows their latest
 * version, so that no edit is lost. Rejects with every original in place.
 */
export async function transferTabs(
  { ids, copy, position, toMain }: TabTransferRequest,
  { getSession, setSession, transferError }: TransferSource,
  signal: AbortSignal,
  onCommitted: () => void
): Promise<void> {
  const { workspace } = window.api
  const windowId = crypto.randomUUID()
  const groupId = crypto.randomUUID()
  const readTabs = (): WorkbenchTab[] => getSession().tabs.filter(({ id }) => ids.includes(id))
  const arrivalIds = new Map(ids.map((id) => [id, copy || toMain ? crypto.randomUUID() : id]))
  const arriving = (tabs: WorkbenchTab[]): WorkbenchTab[] =>
    tabs.map((tab) => ({ ...tab, id: arrivalIds.get(tab.id)!, groupId, temporary: false }))
  let transferId: string | undefined
  const cancel = (): void => {
    if (transferId) void workspace.transfer({ action: 'cancel', transferId }).catch(() => undefined)
  }
  signal.addEventListener('abort', cancel)
  try {
    let sent = readTabs()
    const views = arriving(sent)
    const activeId = arrivalIds.get(
      activeAmong(
        getSession(),
        sent.map(({ id }) => id)
      )
    )!
    if (toMain) {
      transferId = transferIdOf(await workspace.transfer({ action: 'return', activeId, views }))
    } else {
      await saveWorkbenchSession(windowId, {
        tabs: views,
        layout: { kind: 'group', id: groupId, activeId },
        activeGroupId: groupId,
        windowState: floatingWindowState
      })
      signal.throwIfAborted()
      transferId = transferIdOf(
        await workspace.transfer({
          action: 'start',
          window: {
            id: windowId,
            ...(position && {
              bounds: {
                x: Math.round(position.x),
                y: Math.round(position.y),
                width: 900,
                height: 670
              }
            })
          },
          views: views.map(({ id }) => id),
          copy
        })
      )
    }
    signal.throwIfAborted()
    transferIdOf(await workspace.transfer({ action: 'wait', transferId }))
    for (;;) {
      signal.throwIfAborted()
      const latest = readTabs()
      const issue = transferError(latest)
      if (issue) throw new TransferError(issue)
      if (!latest.length) throw new TransferError('The views no longer exist.')
      // Every edit replaces its tab object.
      if (latest.length === sent.length && latest.every((tab, index) => tab === sent[index])) break
      sent = latest
      transferIdOf(
        await workspace.transfer({ action: 'update', transferId, views: arriving(latest) })
      )
    }
    const before = getSession()
    // Nothing may run between the comparison above and the removal, or it could miss an edit.
    const remaining = copy ? before : removeTabs(before, ids)
    if (!copy) setSession(remaining)
    onCommitted()
    try {
      transferIdOf(await workspace.transfer({ action: 'complete', transferId }))
    } catch (error) {
      if (!copy)
        setSession((current) => (current === remaining ? before : returnTabs(current, sent)))
      throw error
    }
  } catch (error) {
    if (transferId)
      await workspace.transfer({ action: 'cancel', transferId }).catch(() => undefined)
    if (!toMain) await deleteWorkbenchSession(windowId).catch(() => undefined)
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
  }
  if (toMain && !getSession().tabs.length) await workspace.close()
}
