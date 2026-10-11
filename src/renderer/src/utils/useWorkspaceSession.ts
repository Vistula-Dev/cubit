import { useEffect, useState } from 'react'
import { emptyWorkspace, restoreWorkspace, type WorkspaceSession } from '../models/workspaceTabs'

// IndexedDB also accommodates attachment drafts larger than localStorage's quota.
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('workspace', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('session')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function useWorkspaceSession(): {
  session: WorkspaceSession
  setSession: React.Dispatch<React.SetStateAction<WorkspaceSession>>
  loaded: boolean
  error: string | null
} {
  const [session, setSession] = useState(emptyWorkspace)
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
        const request = transaction.objectStore('session').get('current')
        transaction.oncomplete = () => {
          if (cancelled) {
            db.close()
            return
          }
          setSession(restoreWorkspace(request.result))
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
  }, [])
  useEffect(() => {
    if (!database || !loaded) return
    const transaction = database.transaction('session', 'readwrite')
    transaction.objectStore('session').put(session, 'current')
    transaction.oncomplete = () => setError(null)
    transaction.onerror = () =>
      setError(
        'Could not save the workspace. Keep the app open and free disk space before restarting.'
      )
  }, [database, loaded, session])
  useEffect(() => () => database?.close(), [database])
  return { session, setSession, loaded, error }
}
