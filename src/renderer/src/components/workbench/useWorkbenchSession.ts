import { WorkbenchSessionStore } from './WorkbenchSessionStore'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { restoreWorkbench, type WorkbenchSession } from '../../models/workbenchTabs'

import { deleteUnreferencedAttachments, openWorkbenchDatabase } from './workbenchStorage'
import { SessionPersistence } from './SessionPersistence'

export function workbenchSessionId(): string {
  const match = /^#workspace=([0-9a-f-]{36})$/i.exec(window.location.hash)
  return match?.[1] ?? 'current'
}

export function isFloatingWindow(): boolean {
  return workbenchSessionId() !== 'current'
}

async function changeSessions(change: (sessions: IDBObjectStore) => void): Promise<void> {
  const database = await openWorkbenchDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('session', 'readwrite')
      change(transaction.objectStore('session'))
      transaction.oncomplete = () => resolve()
      transaction.onerror = () =>
        reject(new Error('Could not save the workspace. Keep the original view open and retry.'))
      transaction.onabort = () => reject(new Error('Workspace save was interrupted.'))
    })
  } finally {
    database.close()
  }
}

export function saveWorkbenchSession(id: string, session: WorkbenchSession): Promise<void> {
  return changeSessions((sessions) => sessions.put(session, id))
}

export function deleteWorkbenchSession(id: string): Promise<void> {
  return changeSessions((sessions) => sessions.delete(id))
}

export function useWorkbenchSession(): {
  session: WorkbenchSession
  getSession: WorkbenchSessionStore['getSession']
  getDraft: WorkbenchSessionStore['getDraft']
  queueDraft: WorkbenchSessionStore['queueDraft']
  setDraft: WorkbenchSessionStore['setDraft']
  getValue: WorkbenchSessionStore['getValue']
  getLatestValue: WorkbenchSessionStore['getLatestValue']
  setValue: WorkbenchSessionStore['setValue']
  getWindowState: WorkbenchSessionStore['getWindowState']
  setWindowState: WorkbenchSessionStore['setWindowState']
  queueValue: WorkbenchSessionStore['queueValue']
  subscribeValues: WorkbenchSessionStore['subscribeValues']
  setSession: React.Dispatch<React.SetStateAction<WorkbenchSession>>
  loaded: boolean
  error: string | null
} {
  const [store] = useState(() => new WorkbenchSessionStore())
  const session = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const setSession = store.setSession
  const [database, setDatabase] = useState<IDBDatabase | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void openWorkbenchDatabase()
      .then((db) => {
        if (cancelled) {
          db.close()
          return
        }
        const transaction = db.transaction('session', 'readonly')
        const request = transaction.objectStore('session').get(workbenchSessionId())
        let restored: WorkbenchSession
        request.onsuccess = () => {
          restored = restoreWorkbench(request.result)
        }
        transaction.oncomplete = () => {
          if (cancelled) {
            db.close()
            return
          }
          if (workbenchSessionId() === 'current') {
            void window.api.drafts
              .request({ action: 'list' })
              .then((reply) => {
                if (!cancelled && reply.ok) deleteUnreferencedAttachments(db, reply.drafts)
              })
              .catch(() => undefined)
          }
          store.restore(restored)
          setDatabase(db)
          setLoaded(true)
        }
        transaction.onabort = () => {
          db.close()
          setError('Could not restore the workspace. Reload to retry.')
        }
      })
      .catch(() => setError('Workspace storage is unavailable. Reload to retry.'))
    return () => {
      cancelled = true
    }
  }, [store])
  useEffect(() => {
    if (!database || !loaded) return
    const persistence = new SessionPersistence(store, () => {
      const transaction = database.transaction('session', 'readwrite')
      transaction.objectStore('session').put(store.getSession(), workbenchSessionId())
      // A closing page cannot wait for the write, which is dropped unless it is already committed.
      transaction.commit()
      transaction.oncomplete = () => setError(null)
      // A full disk can abort the commit without an error event.
      transaction.onabort = () =>
        setError(
          'Could not save the workspace. Keep the app open and free disk space before restarting.'
        )
    })
    persistence.start()
    window.addEventListener('pagehide', persistence.flush)
    return () => {
      window.removeEventListener('pagehide', persistence.flush)
      persistence.stop()
    }
  }, [database, loaded, store])
  useEffect(() => () => database?.close(), [database])
  return {
    session,
    setSession,
    getSession: store.getSession,
    getDraft: store.getDraft,
    queueDraft: store.queueDraft,
    setDraft: store.setDraft,
    getValue: store.getValue,
    getLatestValue: store.getLatestValue,
    setValue: store.setValue,
    getWindowState: store.getWindowState,
    setWindowState: store.setWindowState,
    queueValue: store.queueValue,
    subscribeValues: store.subscribeValues,
    loaded,
    error
  }
}
