import type { Conversation } from '../../../../shared/conversations'
import type { Place } from '../../../../shared/place'
import type { TabContent } from '../../models/workbenchTabs'

export type PlaceResult = 'opened' | 'missing'

/** Where a place is shown, or its closest existing parent when the record is gone. */
export interface PlaceLocation {
  /** Null when the place is in Settings or nothing around it exists. */
  content: TabContent | null
  exists: boolean
  /** The Conversation that the tab shows, once read. */
  conversation?: Conversation
  /** Values that make the tab show the part with the place. */
  tabValues?: Record<string, string>
}

export interface PlaceRequest {
  place: Place
  resolve: (result: PlaceResult | Promise<PlaceResult>) => void
}

/** Kinds with an element that calls `usePlaceTarget`. The others open only their tab. */
const kindsWithTarget = new Set<Place['kind']>([
  'message',
  'activity',
  'request',
  'retry',
  'setting',
  'projectSettings'
])

/** Holds the one place that was asked for until its element is drawn. */
export class PlaceRequests {
  private waiting: PlaceRequest | null = null
  private latest: Promise<PlaceResult> | null = null
  private calls = 0
  private listeners = new Set<() => void>()

  current = (): PlaceRequest | null => this.waiting

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Resolves once the place is in view. A call replaced by a newer one resolves with that one. */
  open(
    place: Place,
    locate: () => Promise<PlaceLocation>,
    show: (location: PlaceLocation) => void
  ): Promise<PlaceResult> {
    const replaced = this.waiting
    this.wait(null)
    const result = this.follow(++this.calls, place, locate, show)
    this.latest = result
    replaced?.resolve(result)
    return result
  }

  /** Claims the request for the element that shows its place. Only the first claim succeeds. */
  arrive(request: PlaceRequest): boolean {
    if (this.waiting !== request) return false
    this.wait(null)
    request.resolve('opened')
    return true
  }

  private async follow(
    call: number,
    place: Place,
    locate: () => Promise<PlaceLocation>,
    show: (location: PlaceLocation) => void
  ): Promise<PlaceResult> {
    const location = await locate()
    if (call !== this.calls) return this.latest!
    show(location)
    if (!location.exists) return 'missing'
    if (!kindsWithTarget.has(place.kind)) return 'opened'
    return new Promise((resolve) => this.wait({ place, resolve }))
  }

  private wait(request: PlaceRequest | null): void {
    if (this.waiting === request) return
    this.waiting = request
    for (const listener of this.listeners) listener()
  }
}
