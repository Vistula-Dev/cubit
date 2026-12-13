import { useEffect, type ReactNode } from 'react'
import { Text } from '@mantine/core'
import { SettingsContext, useSettingsState } from '../utils/useSettings'

export function SettingsProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const value = useSettingsState()
  const settings = value.reply.settings
  useEffect(() => {
    document.documentElement.style.setProperty('--font-sans', settings['appearance.fontFamily'])
    document.documentElement.style.setProperty('--font-chat', settings['appearance.chatFontFamily'])
    document.documentElement.style.setProperty('--font-mono', settings['appearance.codeFontFamily'])
    document.documentElement.style.fontSize = `${settings['appearance.fontSize']}px`
    document.body.style.zoom = String(settings['appearance.zoom'])
  }, [settings])
  return (
    <SettingsContext.Provider value={value}>
      {value.reply.error && (
        <Text
          role="alert"
          size="sm"
          className="fixed bottom-4 left-1/2 z-50 max-w-xl -translate-x-1/2 rounded-md border border-danger/40 bg-background-secondary px-3 py-2 text-foreground shadow-lg"
        >
          {value.reply.error}
        </Text>
      )}
      {value.loaded ? children : <Text role="status">Loading settings…</Text>}
    </SettingsContext.Provider>
  )
}
