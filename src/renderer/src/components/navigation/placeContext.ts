import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Place } from '../../../../shared/place'
import { TabContext } from '../workbench/tabContext'
import type { PlaceRequest, PlaceRequests, PlaceResult } from './PlaceRequests'

export type OpenPlace = (place: Place) => Promise<PlaceResult>

export const OpenPlaceContext = createContext<OpenPlace | null>(null)
export const PlaceRequestsContext = createContext<PlaceRequests | null>(null)

/** Opens a place in this window and jumps to it once it is drawn. */
export function useOpenPlace(): OpenPlace {
  const open = useContext(OpenPlaceContext)
  if (!open) throw new Error('Place navigation is unavailable.')
  return open
}

export function usePlaceRequests(): PlaceRequests {
  const requests = useContext(PlaceRequestsContext)
  if (!requests) throw new Error('Place navigation is unavailable.')
  return requests
}

/** The place being opened, if it matches and this view has the focus. */
export function usePlaceRequest(matches: (place: Place) => boolean): PlaceRequest | null {
  const requests = usePlaceRequests()
  const focused = useContext(TabContext)?.focused ?? true
  return useSyncExternalStore(requests.subscribe, () => {
    const request = requests.current()
    return request && focused && matches(request.place) ? request : null
  })
}
