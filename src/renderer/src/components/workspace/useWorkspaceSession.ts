import { WorkspaceSessionStore } from '../../models/WorkspaceSessionStore'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { restoreWorkspace, type WorkspaceSession } from '../../models/workspaceTabs'

// IndexedDB also accommodates attachment drafts larger than localStorage's quota.
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('workspace', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('session')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function workspaceSessionId(): string {
  const match = /^#workspace=([0-9a-f-]{36})$/i.exec(window.location.hash)
  return match?.[1] ?? 'current'
}

export async function saveWorkspaceSession(id: string, session: WorkspaceSession): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('session', 'readwrite')
      transaction.objectStore('session').put(session, id)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () =>
        reject(new Error('Could not save the workspace. Keep the original view open and retry.'))
      transaction.onabort = () => reject(new Error('Workspace save was interrupted.'))
    })
  } finally {
    database.close()
  }
}

export function useWorkspaceSession(): {
  session: WorkspaceSession
  getSession: WorkspaceSessionStore['getSession']
  getDraft: WorkspaceSessionStore['getDraft']
  setDraft: WorkspaceSessionStore['setDraft']
  setSession: React.Dispatch<React.SetStateAction<WorkspaceSession>>
  loaded: boolean
  error: string | null
} {
  const [store] = useState(() => new WorkspaceSessionStore())
  const session = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const setSession = store.setSession
  const [database, setDatabase] = useState<IDBDatabase | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void openDatabase()
      .then((db) => {
        if (cancelled) {
          db.close()
          return
        }
        const transaction = db.transaction('session', 'readonly')
        const request = transaction.objectStore('session').get(workspaceSessionId())
        transaction.oncomplete = () => {
          if (cancelled) {
            db.close()
            return
          }
          store.restore(restoreWorkspace(request.result))
          setDatabase(db)
          setLoaded(true)
        }
        transaction.onerror = () => {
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
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = (): void => {
      clearTimeout(timer)
      timer = undefined
      const transaction = database.transaction('session', 'readwrite')
      transaction.objectStore('session').put(store.getSession(), workspaceSessionId())
      transaction.oncomplete = () => setError(null)
      transaction.onerror = () =>
        setError(
          'Could not save the workspace. Keep the app open and free disk space before restarting.'
        )
    }
    const unsubscribe = store.onChange((structural) => {
      // Navigation must be durable before another view reads the workspace.
      if (structural) save()
      else if (timer === undefined) timer = setTimeout(save, 150)
    })
    const flush = (): void => {
      if (timer !== undefined) save()
    }
    window.addEventListener('pagehide', flush)
    save()
    return () => {
      unsubscribe()
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [database, loaded, store])
  useEffect(() => () => database?.close(), [database])
  return {
    session,
    setSession,
    getSession: store.getSession,
    getDraft: store.getDraft,
    setDraft: store.setDraft,
    loaded,
    error
  }
}
