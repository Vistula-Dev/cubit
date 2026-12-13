import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  defaultSettings,
  settingsSchema,
  settingsPatchSchema,
  type AppSettings,
  type SettingsReply
} from '../../shared/settings.ts'
import { providerConfigSchema } from '../../shared/providers.ts'

const legacyProvidersSchema = z
  .object({
    codex: providerConfigSchema,
    // Standalone ProviderStore files include every provider known when they were written.
    claude: providerConfigSchema.optional(),
    antigravity: providerConfigSchema.optional(),
    ollama: providerConfigSchema,
    lmstudio: providerConfigSchema,
    credential: z.string().nullable()
  })
  .strict()

export class SettingsStore {
  readonly path: string
  private readonly directory: string
  private settings: AppSettings = structuredClone(defaultSettings)
  private text = ''
  private error: string | null = null
  private queue: Promise<void> = Promise.resolve()
  private watcher?: FSWatcher
  private timer?: ReturnType<typeof setTimeout>
  private listeners = new Set<(reply: SettingsReply) => void>()
  beforeChange: (previous: AppSettings, next: AppSettings) => Promise<void> = async () => {}
  afterChange: (previous: AppSettings, next: AppSettings) => Promise<void> = async () => {}

  constructor(directory: string) {
    this.directory = directory
    this.path = join(directory, 'settings.json')
  }

  snapshot(): SettingsReply {
    return {
      settings: structuredClone(this.settings),
      text: this.text,
      path: this.path,
      error: this.error
    }
  }

  subscribe(listener: (reply: SettingsReply) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async load(): Promise<void> {
    await mkdir(this.directory, { recursive: true })
    try {
      await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      let providers = defaultSettings.providers
      try {
        const legacy = legacyProvidersSchema.parse(
          JSON.parse(await readFile(join(this.directory, 'providers.json'), 'utf8'))
        )
        providers = {
          codex: legacy.codex,
          claude: legacy.claude ?? defaultSettings.providers.claude,
          antigravity: legacy.antigravity ?? defaultSettings.providers.antigravity,
          ollama: legacy.ollama,
          lmstudio: legacy.lmstudio
        }
      } catch (legacyError) {
        if ((legacyError as NodeJS.ErrnoException).code !== 'ENOENT') {
          this.error =
            'Existing provider settings could not be migrated. Repair providers.json and restart.'
          return
        }
      }
      await this.save({ providers })
    }
    await this.reload()
  }

  watch(): void {
    this.watcher = watch(this.directory, (_event, filename) => {
      if (filename !== 'settings.json') return
      clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.enqueue(() => this.reload()), 150)
    })
    this.watcher.on('error', () => {
      this.error = 'Settings file monitoring stopped. Restart the app to reload external changes.'
      this.emit()
    })
  }

  close(): void {
    clearTimeout(this.timer)
    this.watcher?.close()
  }

  async refresh(): Promise<void> {
    await this.enqueue(() => this.reload())
  }

  private emit(): void {
    const reply = this.snapshot()
    for (const listener of this.listeners) listener(reply)
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const result = this.queue.then(operation)
    this.queue = result.catch(() => {})
    return result
  }

  private async reload(): Promise<void> {
    try {
      const text = await readFile(this.path, 'utf8')
      if (text === this.text && !this.error) return
      this.text = text
      const next = settingsSchema.parse(JSON.parse(text))
      await this.beforeChange(this.settings, next)
      const previous = this.settings
      this.settings = next
      this.error = null
      await this.afterChange(previous, next)
    } catch (error) {
      this.error = this.message(error)
    }
    this.emit()
  }

  private message(error: unknown): string {
    if (error instanceof z.ZodError)
      return error.issues
        .map((issue) => `${issue.path.join('.') || 'settings'}: ${issue.message}`)
        .join('; ')
    if (error instanceof SyntaxError) return 'Invalid settings JSON. Fix the file to apply changes.'
    if (error instanceof Error && !('code' in error)) return error.message
    return 'Could not read or save settings.json. Check file permissions and available disk space.'
  }

  private async save(
    document: unknown,
    text = JSON.stringify(document, null, 2) + '\n',
    expectedText?: string
  ): Promise<void> {
    const next = settingsSchema.parse(document)
    await this.beforeChange(this.settings, next)
    await writeFile(`${this.path}.tmp`, text, { mode: 0o600 })
    if (expectedText !== undefined && (await readFile(this.path, 'utf8')) !== expectedText)
      throw new Error('Settings changed while you were editing. Reload the JSON before saving.')
    await rename(`${this.path}.tmp`, this.path)
    const previous = this.settings
    this.settings = next
    this.text = text
    this.error = null
    await this.afterChange(previous, next)
    this.emit()
  }

  async patch(input: unknown): Promise<void> {
    const patch = settingsPatchSchema.parse(input)
    await this.enqueue(async () => {
      const text = await readFile(this.path, 'utf8')
      const document = JSON.parse(text)
      settingsSchema.parse(document)
      await this.save(
        {
          ...document,
          ...patch,
          ...(patch.providers ? { providers: { ...document.providers, ...patch.providers } } : {})
        },
        undefined,
        text
      )
    })
  }

  async write(text: string, expectedText: string): Promise<void> {
    await this.enqueue(async () => {
      if ((await readFile(this.path, 'utf8')) !== expectedText)
        throw new Error('Settings changed while you were editing. Reload the JSON before saving.')
      await this.save(JSON.parse(text), text, expectedText)
    })
  }

  async migrateSidebar(grouped?: boolean, split?: number): Promise<void> {
    await this.enqueue(async () => {
      const text = await readFile(this.path, 'utf8')
      const document = JSON.parse(text)
      settingsSchema.parse(document)
      if (document['sidebar.groupByProject'] === undefined && grouped !== undefined)
        document['sidebar.groupByProject'] = grouped
      if (document['sidebar.split'] === undefined && split !== undefined)
        document['sidebar.split'] = split
      await this.save(document, undefined, text)
    })
  }
}
