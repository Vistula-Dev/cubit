import { createContext, useContext, useEffect, useState } from 'react'
import {
  defaultSettings,
  type SettingsReply,
  type SettingsRequest
} from '../../../../shared/settings'

interface SettingsContextValue {
  reply: SettingsReply
  loaded: boolean
  request: (request: SettingsRequest) => Promise<SettingsReply>
}
export const SettingsContext = createContext<SettingsContextValue | null>(null)

export function useSettingsState(): SettingsContextValue {
  const [reply, setReply] = useState<SettingsReply>({
    ok: true,
    settings: defaultSettings,
    text: '',
    path: '',
    unknownKeys: []
  })
  const [loaded, setLoaded] = useState(false)
  const request = (input: SettingsRequest): Promise<SettingsReply> =>
    window.api.settings
      .request(input)
      .catch((): SettingsReply => ({
        ...reply,
        ok: false,
        error: 'Settings are unavailable. Retry or restart the app.'
      }))
      .then((next) => {
        setReply(next)
        return next
      })
  useEffect(() => {
    let current = true
    const unsubscribe = window.api.settings.onChanged((next) => {
      if (current) setReply(next)
    })
    void window.api.settings
      .request({ action: 'state' })
      .then((next) => {
        if (current) {
          setReply(next)
          setLoaded(true)
        }
      })
      .catch(() => {
        if (current) {
          setReply((value) => ({
            ...value,
            ok: false,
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
