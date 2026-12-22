import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { ZodType } from 'zod'
import type { PersistenceSchemaVersion } from './schemas.ts'

export type PersistenceError =
  | { code: 'read_failed'; message: string; cause?: unknown }
  | { code: 'corrupt'; message: string }
  | { code: 'incompatible'; message: string }
  | { code: 'invalid'; message: string }
  | { code: 'write_failed'; message: string; cause?: unknown }

export type PersistenceResult<T> = { ok: true; value: T } | { ok: false; error: PersistenceError }

interface VersionedDocument {
  savedAt?: string
  schemaVersion: PersistenceSchemaVersion
}

export class AtomicJsonFile<T extends VersionedDocument> {
  private readonly directory: string
  private readonly filename: string
  private readonly schema: ZodType<T>
  private readonly schemaVersion: PersistenceSchemaVersion

  constructor(
    directory: string,
    filename: string,
    schema: ZodType<T>,
    schemaVersion: PersistenceSchemaVersion
  ) {
    this.directory = directory
    this.filename = filename
    this.schema = schema
    this.schemaVersion = schemaVersion
  }

  async read(defaultValue: T): Promise<PersistenceResult<T>> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if (isMissingFile(error)) return { ok: true, value: defaultValue }
      return { ok: false, error: readFailure(error) }
    }

    let document: unknown
    try {
      document = JSON.parse(text)
    } catch {
      return { ok: false, error: { code: 'corrupt', message: 'Persisted data is not valid JSON.' } }
    }

    if (
      !isRecord(document) ||
      !isSchemaVersion(document.schemaVersion) ||
      !isCurrentSchemaVersion(document.schemaVersion, this.schemaVersion)
    ) {
      return {
        ok: false,
        error: {
          code: 'incompatible',
          message: 'Persisted data uses an unsupported schema version.'
        }
      }
    }

    const result = this.schema.safeParse(document)
    return result.success
      ? { ok: true, value: result.data }
      : { ok: false, error: { code: 'invalid', message: 'Persisted data has an invalid shape.' } }
  }

  async write(document: T): Promise<PersistenceResult<void>> {
    if (!hasCurrentSchemaVersion(document, this.schemaVersion)) {
      return {
        ok: false,
        error: {
          code: 'incompatible',
          message: 'Refusing to overwrite persisted data with an unsupported schema version.'
        }
      }
    }

    const savedDocument = {
      ...document,
      savedAt: new Date().toISOString(),
      schemaVersion: this.schemaVersion
    }
    if (!this.schema.safeParse(savedDocument).success) {
      return {
        ok: false,
        error: { code: 'invalid', message: 'Refusing to write an invalid document.' }
      }
    }

    const temporaryPath = join(this.directory, `.${basename(this.filename)}.${randomUUID()}.tmp`)
    try {
      await mkdir(this.directory, { recursive: true })
      const existingVersionError = await this.getExistingVersionError()
      if (existingVersionError) return { ok: false, error: existingVersionError }
      const file = await open(temporaryPath, 'wx')
      try {
        await file.writeFile(JSON.stringify(savedDocument))
        await file.sync()
      } finally {
        await file.close()
      }
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(temporaryPath, this.path)
          break
        } catch (error) {
          if (
            process.platform !== 'win32' ||
            attempt >= 5 ||
            !isRecord(error) ||
            typeof error.code !== 'string' ||
            !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)
          )
            throw error
          // Windows can briefly lock the destination while another process reads it.
          await delay(20 * (attempt + 1))
        }
      }
      return { ok: true, value: undefined }
    } catch (cause) {
      await rm(temporaryPath, { force: true }).catch(() => undefined)
      return {
        ok: false,
        error: { code: 'write_failed', message: 'Could not save persisted data.', cause }
      }
    }
  }

  private get path(): string {
    return join(this.directory, this.filename)
  }

  private async getExistingVersionError(): Promise<PersistenceError | undefined> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      return isMissingFile(error) ? undefined : readFailure(error)
    }

    try {
      const document: unknown = JSON.parse(text)
      if (!isRecord(document) || !isSchemaVersion(document.schemaVersion)) {
        return { code: 'corrupt', message: 'Persisted data has no valid schema version.' }
      }
      return isCurrentSchemaVersion(document.schemaVersion, this.schemaVersion)
        ? undefined
        : {
            code: 'incompatible',
            message: 'Refusing to overwrite persisted data with an unsupported schema version.'
          }
    } catch {
      return { code: 'corrupt', message: 'Persisted data is not valid JSON.' }
    }
  }
}

function readFailure(cause: unknown): PersistenceError {
  return { code: 'read_failed', message: 'Could not read persisted data.', cause }
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return isRecord(error) && error.code === 'ENOENT'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isSchemaVersion(value: unknown): value is PersistenceSchemaVersion {
  return (
    isRecord(value) &&
    typeof value.major === 'number' &&
    Number.isInteger(value.major) &&
    value.major > 0 &&
    typeof value.minor === 'number' &&
    Number.isInteger(value.minor) &&
    value.minor >= 0
  )
}

function isCurrentSchemaVersion(
  version: PersistenceSchemaVersion,
  schemaVersion: PersistenceSchemaVersion
): boolean {
  return version.major === schemaVersion.major && version.minor === schemaVersion.minor
}

function hasCurrentSchemaVersion(
  document: unknown,
  schemaVersion: PersistenceSchemaVersion
): boolean {
  return (
    isRecord(document) &&
    isSchemaVersion(document.schemaVersion) &&
    isCurrentSchemaVersion(document.schemaVersion, schemaVersion)
  )
}
