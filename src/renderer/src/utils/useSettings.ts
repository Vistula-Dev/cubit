import { createContext, useContext, useEffect, useState } from 'react'
import { defaultSettings, type SettingsReply, type SettingsRequest } from '../../../shared/settings'

interface SettingsContextValue {
  reply: SettingsReply
  loaded: boolean
  request: (request: SettingsRequest) => Promise<SettingsReply>
}
export const SettingsContext = createContext<SettingsContextValue | null>(null)

export function useSettingsState(): SettingsContextValue {
  const [reply, setReply] = useState<SettingsReply>({
    settings: defaultSettings,
    text: '',
    path: '',
    error: null
  })
  const [loaded, setLoaded] = useState(false)
  const request = async (input: SettingsRequest): Promise<SettingsReply> => {
    try {
      const next = await window.api.settings.request(input)
      setReply(next)
      return next
    } catch {
      const next = { ...reply, error: 'Settings are unavailable. Retry or restart the app.' }
      setReply(next)
      return next
    }
  }
  useEffect(() => {
    let current = true
    const unsubscribe = window.api.settings.onChanged((next) => {
      if (current) setReply(next)
    })
    void window.api.settings
      .request({ action: 'read' })
      .then(async (initial) => {
        let next = initial
        if (!initial.error) {
          try {
            const grouped: unknown = JSON.parse(localStorage.getItem('sidebar-grouped') ?? 'null')
            const split: unknown = JSON.parse(localStorage.getItem('sidebar-split') ?? 'null')
            if (
              typeof grouped === 'boolean' ||
              (typeof split === 'number' && split >= 15 && split <= 85)
            ) {
              next = await window.api.settings.request({
                action: 'migrateSidebar',
                ...(typeof grouped === 'boolean' ? { grouped } : {}),
                ...(typeof split === 'number' && split >= 15 && split <= 85 ? { split } : {})
              })
              if (!next.error) {
                localStorage.removeItem('sidebar-grouped')
                localStorage.removeItem('sidebar-split')
              }
            }
          } catch {
            /* Keep legacy preferences until migration succeeds. */
          }
        }
        if (current) {
          setReply(next)
          setLoaded(true)
        }
      })
      .catch(() => {
        if (current) {
          setReply((value) => ({
            ...value,
            error: 'Settings could not be loaded. Restart the app.'
          }))
          setLoaded(true)
        }
      })
    return () => {
      current = false
      unsubscribe()
    }
  }, [])
  return { reply, loaded, request }
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext)
  if (!context) throw new Error('SettingsProvider is required.')
  return context
}
