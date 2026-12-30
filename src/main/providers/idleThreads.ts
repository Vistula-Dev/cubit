const threadsMax = 50

/** The longest unused Threads beyond the limit, without those that must be kept. */
export function idleThreads<Thread>(
  threads: Map<string, Thread>,
  canResume: (thread: Thread) => boolean
): string[] {
  return [...threads]
    .slice(0, Math.max(0, threads.size - threadsMax))
    .filter(([, thread]) => canResume(thread))
    .map(([id]) => id)
}
