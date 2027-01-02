import { useSyncExternalStore } from 'react'
import { localDay } from '../../../../shared/localDay'

const checkMilliseconds = 15_000

/** Timers can fire late after sleep, so the day is also checked when the user comes back. */
function subscribe(listener: () => void): () => void {
  const timer = window.setInterval(listener, checkMilliseconds)
  window.addEventListener('focus', listener)
  document.addEventListener('visibilitychange', listener)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('focus', listener)
    document.removeEventListener('visibilitychange', listener)
  }
}

/** The current local day and its time zone, kept current past midnight and while traveling. */
export function useLocalDay(): { today: string; timeZone: string } {
  return {
    today: useSyncExternalStore(subscribe, () => localDay(new Date())),
    timeZone: useSyncExternalStore(
      subscribe,
      () => Intl.DateTimeFormat().resolvedOptions().timeZone
    )
  }
}
