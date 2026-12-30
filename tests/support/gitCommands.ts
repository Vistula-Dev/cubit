import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

interface TraceEvent {
  event: string
  sid: string
  argv: string[]
}

/** The Git commands started by an operation, as traced by Git, without those Git starts itself. */
export async function gitCommands(operation: () => Promise<unknown>): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-git-trace-'))
  const trace = join(directory, 'trace')
  const previous = process.env.GIT_TRACE2_EVENT
  process.env.GIT_TRACE2_EVENT = trace
  try {
    await operation()
    const events = (await readFile(trace, 'utf8').catch(() => '')).split('\n').filter(Boolean)
    return events
      .map((line) => JSON.parse(line) as TraceEvent)
      .filter(({ event, sid }) => event === 'start' && !sid.includes('/'))
      .map(({ argv }) => argv.slice(1).join(' '))
  } finally {
    if (previous === undefined) delete process.env.GIT_TRACE2_EVENT
    else process.env.GIT_TRACE2_EVENT = previous
    await rm(directory, { recursive: true, force: true })
  }
}
