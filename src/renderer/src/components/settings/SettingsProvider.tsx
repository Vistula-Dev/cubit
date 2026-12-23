import { useEffect, type ReactNode } from 'react'
import { replyError } from '../../../../shared/actionReply'
import { Text } from '@mantine/core'
import { SettingsContext, useSettingsState } from '../workbench/useSettings'
import { DismissibleErrorNotice } from '../GlobalNoticeStack'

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
      <DismissibleErrorNotice
        message={replyError(value.reply)}
        dismissLabel="Dismiss settings error"
      />
      {value.loaded ? children : <Text role="status">Loading settings…</Text>}
    </SettingsContext.Provider>
  )
}
