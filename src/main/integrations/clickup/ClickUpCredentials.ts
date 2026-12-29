import { TaskSourceError } from '../taskSources/TaskSourceError.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import { join } from 'node:path'
import { z } from 'zod'
import { encryptsSecurely, type CredentialEncryption } from '../../CredentialEncryption.ts'
import { AtomicJsonFile } from '../../persistence/AtomicJsonFile.ts'

const schema = z
  .object({
    schemaVersion: z.object({ major: z.literal(1), minor: z.literal(0) }),
    savedAt: z.string().optional(),
    token: z.string().nullable(),
    account: z.object({ id: z.number().int().positive(), name: z.string() }).nullable()
  })
  .strict()
type CredentialDocument = z.infer<typeof schema>

export class ClickUpCredentials {
  private readonly encryption: CredentialEncryption
  private readonly file: AtomicJsonFile<CredentialDocument>
  private document: Promise<CredentialDocument> | null = null
  /** The token of the document it was decrypted from, so it never outlives a replacement. */
  private decrypted: { document: CredentialDocument; token: string } | null = null
  constructor(directory: string, encryption: CredentialEncryption) {
    this.encryption = encryption
    this.file = new AtomicJsonFile(
      join(directory, 'integrations', 'clickup'),
      'credentials.json',
      schema,
      { major: 1, minor: 0 }
    )
  }
  /** The saved credentials, which are read once until they are saved again. */
  read(): Promise<CredentialDocument> {
    if (this.document) return this.document
    const document = this.readFile()
    this.document = document
    document.catch(() => {
      if (this.document === document) this.document = null
    })
    return document
  }
  private async readFile(): Promise<CredentialDocument> {
    const result = await this.file.read({
      schemaVersion: { major: 1, minor: 0 },
      token: null,
      account: null
    })
    if (!result.ok)
      throw new UserFacingError(
        'ClickUp credentials could not be read. Restore the credential file before retrying.',
        { cause: result.error }
      )
    return result.value
  }
  private assertSecure(): void {
    if (!encryptsSecurely(this.encryption))
      throw new UserFacingError(
        'OS credential encryption is unavailable. Unlock the OS keychain and retry.'
      )
  }
  async token(): Promise<string> {
    this.assertSecure()
    const document = await this.read()
    if (this.decrypted?.document === document) return this.decrypted.token
    if (!document.token)
      throw new TaskSourceError('Connect ClickUp in Settings → Integrations first.', {
        reason: 'signedOut',
        sent: 'no'
      })
    try {
      const token = this.encryption.decryptString(Buffer.from(document.token, 'base64'))
      this.decrypted = { document, token }
      return token
    } catch (error) {
      throw new UserFacingError('ClickUp token could not be decrypted. Enter it again.', {
        cause: error
      })
    }
  }
  async save(token: string | null, account: CredentialDocument['account']): Promise<void> {
    if (token) this.assertSecure()
    const result = await this.file.write({
      schemaVersion: { major: 1, minor: 0 },
      account,
      token: token ? this.encryption.encryptString(token).toString('base64') : null
    })
    this.document = null
    this.decrypted = null
    if (!result.ok)
      throw new UserFacingError(`ClickUp credentials could not be saved: ${result.error.message}`, {
        cause: result.error
      })
  }
}
