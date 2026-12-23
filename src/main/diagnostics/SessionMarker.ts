import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { errorCode } from '../errorCode.ts'
import { replaceFile } from './replaceFile.ts'

const fileName = 'session.json'
const markerSchema = z.object({
  sessionId: z.uuid(),
  lastWorkItemId: z.uuid().nullable(),
  crashCaptured: z.boolean()
})
type Marker = z.infer<typeof markerSchema>

/** A file that exists while the application runs, so that the next start notices a crash. */
export class SessionMarker {
  private readonly directory: string
  private marker: Marker

  constructor(directory: string, sessionId: string) {
    this.directory = directory
    this.marker = { sessionId, lastWorkItemId: null, crashCaptured: false }
  }

  get lastWorkItemId(): string | null {
    return this.marker.lastWorkItemId
  }

  get crashCaptured(): boolean {
    return this.marker.crashCaptured
  }

  /** The marker of an earlier session that did not close cleanly. */
  readPrevious(): Marker | null {
    try {
      return markerSchema.parse(JSON.parse(readFileSync(join(this.directory, fileName), 'utf8')))
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null
      throw error
    }
  }

  update(change: Partial<Omit<Marker, 'sessionId'>>): void {
    this.marker = { ...this.marker, ...change }
    replaceFile(this.directory, fileName, JSON.stringify(this.marker))
  }

  clear(): void {
    rmSync(join(this.directory, fileName), { force: true })
  }
}
