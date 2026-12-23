import { z } from 'zod'
import {
  githubBindingSchema,
  githubPullRequestSchema
} from '../../../shared/integrations/github/contracts.ts'
import { AtomicJsonFile } from '../../persistence/AtomicJsonFile.ts'
import { persistenceSchemaVersionSchema } from '../../persistence/schemas.ts'
import { join } from 'node:path'
import { GitHubError } from './GitHubError.ts'

const documentSchema = z
  .object({
    schemaVersion: persistenceSchemaVersionSchema,
    savedAt: z.string().optional(),
    projects: z.record(z.uuid(), githubBindingSchema),
    workItems: z.record(
      z.uuid(),
      z
        .object({
          projectId: z.uuid(),
          repositoryId: z.number(),
          number: z.number(),
          cached: githubPullRequestSchema.nullable()
        })
        .strict()
    )
  })
  .strict()
export type GitHubDocument = z.infer<typeof documentSchema>

export class GitHubStore {
  private readonly file: AtomicJsonFile<GitHubDocument>
  private queue: Promise<void> = Promise.resolve()
  constructor(directory: string) {
    this.file = new AtomicJsonFile(
      join(directory, 'integrations', 'github'),
      'links.json',
      documentSchema,
      { major: 1, minor: 0 }
    )
  }

  async read(): Promise<GitHubDocument> {
    const result = await this.file.read({
      schemaVersion: { major: 1, minor: 0 },
      projects: {},
      workItems: {}
    })
    if (!result.ok)
      throw new GitHubError(
        'GitHub integration data could not be read. Restore the integration data before retrying.',
        'failed',
        { cause: result.error }
      )
    return result.value
  }

  update(change: (current: GitHubDocument) => GitHubDocument): Promise<void> {
    const operation = this.queue.then(async () => {
      const result = await this.file.write(change(await this.read()))
      if (!result.ok)
        throw new GitHubError(
          'GitHub integration data could not be saved. Retry before publishing again.',
          'failed',
          { cause: result.error }
        )
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }
}
