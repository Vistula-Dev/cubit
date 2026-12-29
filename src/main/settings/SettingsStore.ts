import { errorCode } from '../errorCode.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomically } from '../persistence/writeFileAtomically.ts'
import {
  defaultSettings,
  settingsSchema,
  settingsPatchSchema,
  type AppSettings,
  type SettingsReply
} from '../../shared/settings.ts'

const unreadable =
  'Could not read or save settings.json. Check file permissions and available disk space.'

export interface SettingsHooks {
  /** Rejecting keeps the current settings. */
  beforeChange: (previous: AppSettings, next: AppSettings) => Promise<void>
  afterChange: (previous: AppSettings, next: AppSettings) => Promise<void>
}

/** Finds the settings this version does not know, at the top level and inside `providers`. */
function unknownSettingPaths(document: unknown): string[][] {
  const issues = settingsSchema.safeParse(document).error?.issues ?? []
  return issues.flatMap(({ path, ...issue }) =>
    issue.code === 'unrecognized_keys' && (path.length === 0 || path[0] === 'providers')
      ? issue.keys.map((key) => [...path.map(String), key])
      : []
  )
}

function unknownSettingNames(text: string): string[] {
  try {
    return unknownSettingPaths(JSON.parse(text)).map((path) => path.join('.'))
  } catch {
    return []
  }
}

/**
 * Checks a settings document, ignoring unknown settings. A rejection names the problem for the
 * person who edited it.
 */
function parseSettings(document: unknown): AppSettings {
  const known = structuredClone(document)
  for (const path of unknownSettingPaths(document)) {
    let parent = known as Record<string, unknown>
    for (const key of path.slice(0, -1)) parent = parent[key] as Record<string, unknown>
    delete parent[path[path.length - 1]]
  }
  const result = settingsSchema.safeParse(known)
  if (result.success) return result.data
  throw new UserFacingError(
    result.error.issues
      .map((issue) => `${issue.path.join('.') || 'settings'}: ${issue.message}`)
      .join('; ')
  )
}

function parseSettingsText(text: string): Record<string, unknown> {
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    throw new UserFacingError('Invalid settings JSON. Fix the file to apply changes.')
  }
  parseSettings(document)
  return document as Record<string, unknown>
}

function formatSettings(document: unknown): string {
  return `${JSON.stringify(document, null, 2)}\n`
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
  private hooks: SettingsHooks = {
    beforeChange: async () => {
      throw new UserFacingError('Settings cannot change until Cubit has started.')
    },
    afterChange: async () => {}
  }

  constructor(directory: string) {
    this.directory = directory
    this.path = join(directory, 'settings.json')
  }

  /** Connects the services that must accept or react to changes. Changes are refused until then. */
  connect(hooks: Partial<SettingsHooks>): void {
    this.hooks = { ...this.hooks, ...hooks }
  }

  snapshot(): SettingsReply {
    const state = {
      settings: structuredClone(this.settings),
      text: this.text,
      path: this.path,
      unknownKeys: unknownSettingNames(this.text)
    }
    return this.error ? { ok: false, error: this.error, ...state } : { ok: true, ...state }
  }

  subscribe(listener: (reply: SettingsReply) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Reads the saved settings, before the services that react to changes exist. */
  async load(): Promise<void> {
    await mkdir(this.directory, { recursive: true })
    try {
      this.text = await readFile(this.path, 'utf8')
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
      this.text = formatSettings({})
      await writeFileAtomically(this.path, this.text)
    }
    try {
      this.settings = parseSettings(parseSettingsText(this.text))
    } catch (error) {
      this.error = userMessage(error, unreadable)
    }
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
      const next = parseSettings(parseSettingsText(text))
      await this.hooks.beforeChange(this.settings, next)
      const previous = this.settings
      this.settings = next
      this.error = null
      await this.hooks.afterChange(previous, next)
    } catch (error) {
      this.error = userMessage(error, unreadable)
    }
    this.emit()
  }

  private async save(
    document: Record<string, unknown>,
    text: string,
    expectedText: string
  ): Promise<void> {
    const next = parseSettings(document)
    await this.hooks.beforeChange(this.settings, next)
    if ((await readFile(this.path, 'utf8')) !== expectedText)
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
      const document = parseSettingsText(text)
      const next = { ...document, ...patch }
      if (patch.providers) {
        const providers = { ...(document.providers as Record<string, object> | undefined) }
        // Merged per provider, so a saved configuration keeps its unknown settings.
        for (const [id, config] of Object.entries(patch.providers))
          providers[id] = { ...providers[id], ...config }
        next.providers = providers
      }
      await this.save(next, formatSettings(next), text)
    })
  }

  async write(text: string, expectedText: string): Promise<void> {
    await this.enqueue(() => this.save(parseSettingsText(text), text, expectedText))
  }
}
