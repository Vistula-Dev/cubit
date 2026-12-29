import { Text } from '@mantine/core'
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import { activeTabId, contentKey } from '../../models/workbenchTabs'
import { GlobalNotice } from '../GlobalNoticeStack'
import type { WorkbenchTabs } from '../workbench/useWorkbenchTabs'
import { locatePlace } from './locatePlace'
import { OpenPlaceContext, PlaceRequestsContext, type OpenPlace } from './placeContext'
import { PlaceRequests, type PlaceLocation } from './PlaceRequests'

function showTab(
  { content, conversation, tabValues = {} }: PlaceLocation,
  tabs: WorkbenchTabs,
  openConversation: (conversation: Conversation) => void
): void {
  if (!content) return
  if (content.kind === 'conversation' && conversation) openConversation(conversation)
  else tabs.open(content, true, activeTabId(tabs.getSession()) ?? undefined)
  const session = tabs.getSession()
  const tab = session.tabs.find(({ id }) => id === activeTabId(session))
  if (!tab || contentKey(tab.content) !== contentKey(content)) return
  for (const [key, value] of Object.entries(tabValues))
    tabs.setValue(tab.id, session.innerFocusedId === tab.id, key, value)
}

/** Lets every view below open a place in this window. */
export function OpenPlaceProvider({
  tabs,
  openConversation,
  children
}: {
  tabs: WorkbenchTabs
  openConversation: (conversation: Conversation) => void
  children: ReactNode
}): React.JSX.Element {
  const [requests] = useState(() => new PlaceRequests())
  const [missing, setMissing] = useState(false)
  const latest = useRef({ tabs, openConversation })
  useLayoutEffect(() => {
    latest.current = { tabs, openConversation }
  }, [tabs, openConversation])
  const open = useCallback<OpenPlace>(
    (place) => {
      setMissing(false)
      return requests.open(
        place,
        () => locatePlace(place),
        (location) => {
          showTab(location, latest.current.tabs, latest.current.openConversation)
          if (location.exists) return
          setMissing(true)
          if (place.kind === 'setting') window.dispatchEvent(new Event('open-provider-settings'))
        }
      )
    },
    [requests]
  )
  return (
    <PlaceRequestsContext.Provider value={requests}>
      <OpenPlaceContext.Provider value={open}>
        {children}
        {missing && (
          <GlobalNotice onDismiss={() => setMissing(false)}>
            <Text size="sm">This place no longer exists.</Text>
          </GlobalNotice>
        )}
      </OpenPlaceContext.Provider>
    </PlaceRequestsContext.Provider>
  )
}
