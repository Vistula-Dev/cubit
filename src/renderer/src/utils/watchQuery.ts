export function watchQuery<T>(
  pending: { current: Promise<T> | null },
  load: () => Promise<T>,
  receive: (value: T) => void,
  intervalMs?: number,
  document: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = window.document
): () => void {
  let disposed = false
  const visible = (): boolean => !disposed && (!intervalMs || !document.hidden)
  const refresh = async (): Promise<void> => {
    if (!visible() || pending.current) return
    pending.current = load()
    try {
      const value = await pending.current
      if (visible()) receive(value)
    } finally {
      pending.current = null
    }
  }
  const start = (): void => {
    void refresh()
  }
  if (pending.current) void pending.current.then(start)
  else start()
  if (!intervalMs)
    return () => {
      disposed = true
    }
  const timer = setInterval(start, intervalMs)
  document.addEventListener('visibilitychange', start)
  return () => {
    disposed = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', start)
  }
}
