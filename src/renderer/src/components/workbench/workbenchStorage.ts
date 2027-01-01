import {
  conversationAttachmentSchema,
  type ConversationAttachment
} from '../../../../shared/conversations.ts'
import type { DraftSummary } from '../../../../shared/drafts.ts'
import type { WorkbenchSession } from '../../models/workbenchTabs.ts'

/** The tab value that holds the text of the message being written. */
export const messageValueKey = 'message-html'

/** The tab value that lists the stored attachments of the message being written. */
export const attachmentValueKey = 'message-attachments'

/** An attachment kept outside the session, which refers to it by id. */
export interface StoredAttachment {
  id: string
  attachment: ConversationAttachment
}

export function openWorkbenchDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('workspace', 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('session'))
        request.result.createObjectStore('session')
      if (!request.result.objectStoreNames.contains('attachments'))
        request.result.createObjectStore('attachments')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function referencedAttachments(
  sessions: WorkbenchSession[],
  drafts: DraftSummary[] = []
): Set<unknown> {
  return new Set([
    ...sessions
      .flatMap(({ tabs, closedTabs = [] }) => [...tabs, ...closedTabs])
      .flatMap(({ values, innerView }) => [values, innerView?.values ?? {}])
      .flatMap((values) => values[attachmentValueKey] ?? []),
    ...drafts.flatMap((draft) => draft.attachmentIds ?? [])
  ])
}

/**
 * Deletes attachments that no saved session of any window refers to.
 * shortcut: a file attached in a floating window within moments of the main window reloading can
 * lose its saved copy, lock across windows if the main window ever reloads in normal use.
 */
export function deleteUnreferencedAttachments(
  database: IDBDatabase,
  drafts: DraftSummary[] = []
): void {
  const transaction = database.transaction(['session', 'attachments'], 'readwrite')
  const sessions = transaction.objectStore('session').getAll()
  const attachments = transaction.objectStore('attachments')
  const ids = attachments.getAllKeys()
  ids.onsuccess = () => {
    const referenced = referencedAttachments(sessions.result, drafts)
    for (const id of ids.result) if (!referenced.has(id)) attachments.delete(id)
  }
}

export async function writeAttachments(records: StoredAttachment[]): Promise<void> {
  const db = await openWorkbenchDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('attachments', 'readwrite')
      for (const record of records) tx.objectStore('attachments').put(record.attachment, record.id)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

/** Reads the attachments that are still stored, skipping missing or invalid records. */
export async function readAttachments(ids: string[]): Promise<StoredAttachment[]> {
  if (!ids.length) return []
  const db = await openWorkbenchDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('attachments', 'readonly')
      const requests = ids.map((id) => tx.objectStore('attachments').get(id))
      tx.oncomplete = () =>
        resolve(
          requests.flatMap((request, index) => {
            const { data } = conversationAttachmentSchema.safeParse(request.result)
            return data ? [{ id: ids[index], attachment: data }] : []
          })
        )
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
