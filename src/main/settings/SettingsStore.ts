import { errorCode } from '../errorCode.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomically } from '../persistence/writeFileAtomically.ts'
import { z } from 'zod'
import {
  defaultSettings,
  settingsSchema,
  settingsPatchSchema,
  type AppSettings,
  type SettingsReply
} from '../../shared/settings.ts'

export interface SettingsHooks {
  /** Rejecting keeps the current settings. */
  beforeChange: (previous: AppSettings, next: AppSettings) => Promise<void>
  afterChange: (previous: AppSettings, next: AppSettings) => Promise<void>
}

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
  private hooks: SettingsHooks = { beforeChange: async () => {}, afterChange: async () => {} }

  constructor(directory: string) {
    this.directory = directory
    this.path = join(directory, 'settings.json')
  }

  /** Connects the services that must accept or react to changed settings. */
  connect(hooks: Partial<SettingsHooks>): void {
    this.hooks = { ...this.hooks, ...hooks }
  }

  snapshot(): SettingsReply {
    const state = {
      settings: structuredClone(this.settings),
      text: this.text,
      path: this.path
    }
    return this.error ? { ok: false, error: this.error, ...state } : { ok: true, ...state }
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
      if (errorCode(error) !== 'ENOENT') throw error
      await this.save({})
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
      await this.hooks.beforeChange(this.settings, next)
      const previous = this.settings
      this.settings = next
      this.error = null
      await this.hooks.afterChange(previous, next)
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
        .slice(0, 500)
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
    await this.hooks.beforeChange(this.settings, next)
    if (expectedText !== undefined && (await readFile(this.path, 'utf8')) !== expectedText)
      throw new UserFacingError(
        'Settings changed while you were editing. Reload the JSON before saving.'
      )
    await writeFileAtomically(this.path, text)
    const previous = this.settings
    this.settings = next
    this.text = text
    this.error = null
    await this.hooks.afterChange(previous, next)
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
        throw new UserFacingError(
          'Settings changed while you were editing. Reload the JSON before saving.'
        )
      await this.save(JSON.parse(text), text, expectedText)
    })
  }
}
