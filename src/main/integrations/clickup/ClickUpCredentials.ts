import { UserFacingError } from '../../UserFacingError.ts'
import { join } from 'node:path'
import { z } from 'zod'
import { AtomicJsonFile } from '../../persistence/AtomicJsonFile.ts'

export interface CredentialEncryption {
  isEncryptionAvailable: () => boolean
  getSelectedStorageBackend?: () => string
  encryptString: (value: string) => Buffer
  decryptString: (value: Buffer) => string
}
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
  private readonly file: AtomicJsonFile<CredentialDocument>
  constructor(
    directory: string,
    private readonly encryption: CredentialEncryption
  ) {
    this.file = new AtomicJsonFile(
      join(directory, 'integrations', 'clickup'),
      'credentials.json',
      schema,
      { major: 1, minor: 0 }
    )
  }
  async read(): Promise<CredentialDocument> {
    const result = await this.file.read({
      schemaVersion: { major: 1, minor: 0 },
      token: null,
      account: null
    })
    if (!result.ok)
      throw new UserFacingError(
        'ClickUp credentials could not be read. Restore the credential file before retrying.'
      )
    return result.value
  }
  private assertSecure(): void {
    if (
      !this.encryption.isEncryptionAvailable() ||
      this.encryption.getSelectedStorageBackend?.() === 'basic_text'
    )
      throw new UserFacingError(
        'OS credential encryption is unavailable. Unlock the OS keychain and retry.'
      )
  }
  async token(): Promise<string> {
    this.assertSecure()
    const { token } = await this.read()
    if (!token) throw new UserFacingError('Connect ClickUp in Settings → Integrations first.')
    try {
      return this.encryption.decryptString(Buffer.from(token, 'base64'))
    } catch {
      throw new UserFacingError('ClickUp token could not be decrypted. Enter it again.')
    }
  }
  async save(token: string | null, account: CredentialDocument['account']): Promise<void> {
    if (token) this.assertSecure()
    const result = await this.file.write({
      schemaVersion: { major: 1, minor: 0 },
      account,
      token: token ? this.encryption.encryptString(token).toString('base64') : null
    })
    if (!result.ok)
      throw new UserFacingError(`ClickUp credentials could not be saved: ${result.error.message}`)
  }
}
