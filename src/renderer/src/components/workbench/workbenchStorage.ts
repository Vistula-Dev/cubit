import {
  conversationAttachmentSchema,
  type ConversationAttachment
} from '../../../../shared/conversations.ts'
import type { WorkbenchSession } from '../../models/workbenchTabs.ts'

export const attachmentValueKey = 'message-attachments'

/** Converts legacy inline records into references, without modifying the input session. */
export function extractAttachments(
  session: WorkbenchSession,
  makeId: () => string = () => crypto.randomUUID()
): {
  session: WorkbenchSession
  attachments: { id: string; attachment: ConversationAttachment }[]
} {
  const attachments: { id: string; attachment: ConversationAttachment }[] = []
  const convert = (values: Record<string, unknown>): Record<string, unknown> => {
    const saved = values[attachmentValueKey]
    if (!Array.isArray(saved)) return values
    let changed = false
    const references = saved.map((value: unknown) => {
      const parsed = conversationAttachmentSchema.safeParse(value)
      if (!parsed.success) return value
      const id = makeId()
      attachments.push({ id, attachment: parsed.data })
      changed = true
      return id
    })
    return changed ? { ...values, [attachmentValueKey]: references } : values
  }
  const convertTab = (tab: WorkbenchSession['tabs'][number]): WorkbenchSession['tabs'][number] => ({
    ...tab,
    values: convert(tab.values),
    ...(tab.innerView
      ? { innerView: { ...tab.innerView, values: convert(tab.innerView.values) } }
      : {})
  })
  const tabs = session.tabs.map(convertTab)
  const closedTabs = session.closedTabs?.map(convertTab)
  return {
    session: attachments.length
      ? { ...session, tabs, ...(closedTabs ? { closedTabs } : {}) }
      : session,
    attachments
  }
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

/** Writes legacy records and their references in the same transaction. */
export function putSession(
  transaction: IDBTransaction,
  id: string,
  session: WorkbenchSession
): WorkbenchSession {
  const migrated = extractAttachments(session)
  const attachments = transaction.objectStore('attachments')
  for (const record of migrated.attachments) attachments.put(record.attachment, record.id)
  transaction.objectStore('session').put(migrated.session, id)
  return migrated.session
}

export async function writeAttachments(
  records: { id: string; attachment: ConversationAttachment }[]
): Promise<void> {
  if (!records.length) return
  const db = await openWorkbenchDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('attachments', 'readwrite')
      for (const record of records) tx.objectStore('attachments').put(record.attachment, record.id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export async function readAttachments(
  ids: string[]
): Promise<{ id: string; attachment: ConversationAttachment }[]> {
  if (!ids.length) return []
  const db = await openWorkbenchDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('attachments', 'readonly')
      const requests = ids.map((id) => tx.objectStore('attachments').get(id))
      tx.oncomplete = () => {
        const records = requests.map((request, index) => ({
          id: ids[index],
          result: conversationAttachmentSchema.safeParse(request.result)
        }))
        if (records.some(({ result }) => !result.success))
          return reject(new Error('Could not restore attachments.'))
        resolve(records.map(({ id, result }) => ({ id, attachment: result.data! })))
      }
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
