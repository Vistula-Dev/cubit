import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ZodType } from 'zod'
import type { PersistenceSchemaVersion } from './schemas'

export type PersistenceError =
  | { code: 'corrupt'; message: string }
  | { code: 'incompatible'; message: string }
  | { code: 'invalid'; message: string }
  | { code: 'write_failed'; message: string }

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
  private readonly legacySchemaMajors: readonly number[]

  constructor(
    directory: string,
    filename: string,
    schema: ZodType<T>,
    schemaVersion: PersistenceSchemaVersion,
    legacySchemaMajors: readonly number[] = []
  ) {
    this.directory = directory
    this.filename = filename
    this.schema = schema
    this.schemaVersion = schemaVersion
    this.legacySchemaMajors = legacySchemaMajors
  }

  async read(defaultValue: T): Promise<PersistenceResult<T>> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if (isMissingFile(error)) return { ok: true, value: defaultValue }
      return { ok: false, error: { code: 'corrupt', message: 'Could not read persisted data.' } }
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
      !this.accepts(document.schemaVersion)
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
    if (!hasWritableSchemaVersion(document, this.schemaVersion)) {
      return {
        ok: false,
        error: {
          code: 'incompatible',
          message: 'Refusing to overwrite persisted data with a newer schema version.'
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
      await rename(temporaryPath, this.path)
      return { ok: true, value: undefined }
    } catch {
      await rm(temporaryPath, { force: true }).catch(() => undefined)
      return {
        ok: false,
        error: { code: 'write_failed', message: 'Could not save persisted data.' }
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
      return isMissingFile(error)
        ? undefined
        : { code: 'corrupt', message: 'Could not read persisted data.' }
    }

    try {
      const document: unknown = JSON.parse(text)
      if (!isRecord(document) || !isSchemaVersion(document.schemaVersion)) {
        return { code: 'corrupt', message: 'Persisted data has no valid schema version.' }
      }
      return this.canOverwrite(document.schemaVersion)
        ? undefined
        : {
            code: 'incompatible',
            message: 'Refusing to overwrite persisted data with an unsupported schema version.'
          }
    } catch {
      return { code: 'corrupt', message: 'Persisted data is not valid JSON.' }
    }
  }

  private accepts(version: PersistenceSchemaVersion): boolean {
    return (
      version.major === this.schemaVersion.major || this.legacySchemaMajors.includes(version.major)
    )
  }

  private canOverwrite(version: PersistenceSchemaVersion): boolean {
    return (
      this.legacySchemaMajors.includes(version.major) ||
      (version.major === this.schemaVersion.major && version.minor <= this.schemaVersion.minor)
    )
  }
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

function hasWritableSchemaVersion(
  document: unknown,
  schemaVersion: PersistenceSchemaVersion
): boolean {
  return (
    isRecord(document) &&
    isSchemaVersion(document.schemaVersion) &&
    document.schemaVersion.major === schemaVersion.major &&
    document.schemaVersion.minor <= schemaVersion.minor
  )
}
