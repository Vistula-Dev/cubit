import { z } from 'zod'
import {
  githubAccountSchema,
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
    clientId: z.string(),
    credential: z.string().nullable(),
    expiresAt: z.number().nullable(),
    account: githubAccountSchema.nullable(),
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
export interface CredentialEncryption {
  isEncryptionAvailable: () => boolean
  getSelectedStorageBackend?: () => string
  encryptString: (value: string) => Buffer
  decryptString: (value: Buffer) => string
}

export class GitHubStore {
  private readonly file: AtomicJsonFile<GitHubDocument>
  private queue: Promise<void> = Promise.resolve()
  constructor(
    directory: string,
    private readonly encryption: CredentialEncryption
  ) {
    this.file = new AtomicJsonFile(
      join(directory, 'integrations', 'github'),
      'state.json',
      documentSchema,
      { major: 1, minor: 0 }
    )
  }

  async read(): Promise<GitHubDocument> {
    const result = await this.file.read({
      schemaVersion: { major: 1, minor: 0 },
      clientId: '',
      credential: null,
      expiresAt: null,
      account: null,
      projects: {},
      workItems: {}
    })
    if (!result.ok)
      throw new GitHubError(
        'GitHub integration data could not be read. Restore the integration data before retrying.'
      )
    return result.value
  }

  update(change: (current: GitHubDocument) => GitHubDocument): Promise<void> {
    const operation = this.queue.then(async () => {
      const result = await this.file.write(change(await this.read()))
      if (!result.ok)
        throw new GitHubError(
          'GitHub integration data could not be saved. Retry before publishing again.'
        )
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }

  assertSecure(): void {
    if (
      !this.encryption.isEncryptionAvailable() ||
      this.encryption.getSelectedStorageBackend?.() === 'basic_text'
    )
      throw new GitHubError(
        'OS credential encryption is unavailable. Unlock your OS keychain and retry.'
      )
  }

  encrypt(token: string): string {
    this.assertSecure()
    return this.encryption.encryptString(token).toString('base64')
  }

  async token(): Promise<string> {
    this.assertSecure()
    const state = await this.read()
    if (
      !state.credential ||
      !state.account ||
      (state.expiresAt !== null && state.expiresAt <= Date.now())
    )
      throw new GitHubError('Connect GitHub in Settings → Integrations before continuing.')
    try {
      return this.encryption.decryptString(Buffer.from(state.credential, 'base64'))
    } catch {
      throw new GitHubError('GitHub credentials could not be decrypted. Sign out and reconnect.')
    }
  }
}
