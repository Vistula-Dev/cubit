import { expect, type Page } from '@playwright/test'
import type { PlaceResult } from '../../src/renderer/src/components/navigation/PlaceRequests'
import type { Place } from '../../src/shared/place'

interface Fiber {
  child: Fiber | null
  sibling: Fiber | null
  memoizedProps: { value?: unknown } | null
}

/** Calls the function of `useOpenPlace`, because no control opens every kind of place yet. */
export async function openPlace(page: Page, place: Place): Promise<PlaceResult> {
  await expect(page.locator('[aria-label="Workspace editors"]')).toBeAttached()
  return page.evaluate(async (place) => {
    const root = document.getElementById('root')!
    const key = Object.keys(root).find((key) => key.startsWith('__reactContainer$'))!
    const container = (root as unknown as Record<string, { stateNode: { current: Fiber } }>)[key]
    const pending: (Fiber | null)[] = [container.stateNode.current]
    while (pending.length) {
      const fiber = pending.pop()
      if (!fiber) continue
      const value = fiber.memoizedProps?.value
      // The provider of the function is directly inside the provider of the requests.
      if (value && typeof value === 'object' && 'arrive' in value)
        return (fiber.child!.memoizedProps!.value as (place: Place) => Promise<PlaceResult>)(place)
      pending.push(fiber.sibling, fiber.child)
    }
    throw Error('Place navigation is not mounted.')
  }, place)
}
