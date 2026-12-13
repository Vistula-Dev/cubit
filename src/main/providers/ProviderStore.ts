import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { SettingsStore } from '../settings/SettingsStore.ts'
import {
  defaultProviderConfig,
  providerConfigSchema,
  providerIds,
  type ProviderConfig,
  type ProviderId
} from '../../shared/providers.ts'

interface CredentialStorage {
  isEncryptionAvailable: () => boolean
  getSelectedStorageBackend?: () => string
  encryptString: (value: string) => Buffer
  decryptString: (value: Buffer) => string
}
const providerShape = Object.fromEntries(
  providerIds.map((id) => [id, providerConfigSchema])
) as Record<ProviderId, typeof providerConfigSchema>
const savedSchema = z
  .object({ ...providerShape, credential: z.string().max(32768).nullable() })
  .strict()
type SavedProviders = z.infer<typeof savedSchema>

export class ProviderStore {
  private data: SavedProviders = {
    codex: defaultProviderConfig('codex'),
    claude: defaultProviderConfig('claude'),
    antigravity: defaultProviderConfig('antigravity'),
    ollama: defaultProviderConfig('ollama'),
    lmstudio: defaultProviderConfig('lmstudio'),
    credential: null
  }
  private writes: Promise<void> = Promise.resolve()
  private directory: string
  private storage: CredentialStorage
  private secrets = new Set<string>()
  readonly settings?: SettingsStore

  constructor(directory: string, storage: CredentialStorage, settings?: SettingsStore) {
    this.directory = directory
    this.storage = storage
    this.settings = settings
  }

  async load(): Promise<void> {
    try {
      const document = JSON.parse(await readFile(join(this.directory, 'providers.json'), 'utf8'))
      this.data = savedSchema.parse(this.settings ? { ...this.data, ...document } : document)
      if (this.settings && this.settings.snapshot().error === null) await this.save((data) => data)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw new Error(
          'Provider settings could not be loaded. Check providers.json in the application data directory.'
        )
    }
  }

  get secure(): boolean {
    return (
      this.storage.isEncryptionAvailable() &&
      this.storage.getSelectedStorageBackend?.() !== 'basic_text'
    )
  }
  get hasCredential(): boolean {
    return this.data.credential !== null
  }
  config(id: ProviderId): ProviderConfig {
    return { ...(this.settings?.snapshot().settings.providers[id] ?? this.data[id]) }
  }

  credential(): string | null {
    if (!this.data.credential) return null
    if (!this.secure)
      throw new Error('OS credential encryption is unavailable. Unlock your OS keychain and retry.')
    try {
      const credential = this.storage.decryptString(Buffer.from(this.data.credential, 'base64'))
      this.secrets.add(credential)
      return credential
    } catch {
      throw new Error('Saved credential could not be decrypted. Import it again.')
    }
  }

  async configure(id: ProviderId, config: ProviderConfig): Promise<void> {
    if (this.settings) return this.settings.patch({ providers: { [id]: config } })
    await this.save((data) => ({ ...data, [id]: providerConfigSchema.parse(config) }))
  }

  async setCredential(value: string | null): Promise<void> {
    if (value !== null && !this.secure)
      throw new Error('OS credential encryption is unavailable; no credential was saved.')
    if (value) this.secrets.add(value)
    const credential = value === null ? null : this.storage.encryptString(value).toString('base64')
    await this.save((data) => ({ ...data, credential }))
  }

  redact<T>(value: T): T {
    let serialized = JSON.stringify(value)
    for (const secret of this.secrets)
      serialized = serialized.replaceAll(JSON.stringify(secret).slice(1, -1), '[redacted]')
    return JSON.parse(serialized) as T
  }

  private save(update: (data: SavedProviders) => SavedProviders): Promise<void> {
    const write = this.writes.then(async () => {
      const next = update(this.data)
      await mkdir(this.directory, { recursive: true })
      const file = join(this.directory, 'providers.json')
      await writeFile(
        `${file}.tmp`,
        JSON.stringify(this.settings ? { credential: next.credential } : next, null, 2),
        { mode: 0o600 }
      )
      await rename(`${file}.tmp`, file)
      this.data = next
    })
    this.writes = write.catch(() => {})
    return write
  }
}
