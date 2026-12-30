import { z } from 'zod'
import { activeWorkSchema, type ActiveWork } from '../../shared/activeWork.ts'
import { snapshotPublisher } from '../snapshotPublisher.ts'
import { reportUnexpectedError } from '../UserFacingError.ts'

type ActiveWorkSource = () => ActiveWork[]

/** Everything Cubit is doing now, read from the services that do it. */
export class ActiveWorkRegistry {
  /** Publishes the list if it changed. Sources call it whenever their work may have changed. */
  readonly changed: () => void
  private readonly sources = new Set<ActiveWorkSource>()

  constructor(publish: (work: ActiveWork[]) => void) {
    this.changed = snapshotPublisher(() => this.snapshot(), z.array(activeWorkSchema), publish)
  }

  /** Adds a source and returns a function that removes it. */
  addSource(read: ActiveWorkSource): () => void {
    this.sources.add(read)
    this.changed()
    return () => {
      this.sources.delete(read)
      this.changed()
    }
  }

  snapshot(): ActiveWork[] {
    return [...this.sources].flatMap((read) => {
      try {
        return read()
      } catch (error) {
        // Work announces its changes here, so a broken source must not make that work fail.
        reportUnexpectedError(error)
        return []
      }
    })
  }
}
