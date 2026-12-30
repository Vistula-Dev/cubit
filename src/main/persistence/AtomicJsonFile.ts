import { errorCode } from '../errorCode.ts'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ZodType } from 'zod'
import type { PersistenceSchemaVersion } from './schemas.ts'
import { writeFileAtomically } from './writeFileAtomically.ts'

export type PersistenceError =
  | { code: 'read_failed'; message: string; cause?: unknown }
  | { code: 'corrupt'; message: string; cause?: unknown }
  | { code: 'incompatible'; message: string }
  | { code: 'invalid'; message: string; cause?: unknown }
  | { code: 'write_failed'; message: string; cause?: unknown }

export type PersistenceResult<T> = { ok: true; value: T } | { ok: false; error: PersistenceError }

export interface AtomicWriteOptions {
  /** Skips full-document Zod validation when the caller already validated changed data. */
  skipValidation?: boolean
}

type VerifiedFileState = { exists: false } | { exists: true; size: number; mtimeMs: number }

interface VersionedDocument {
  savedAt?: string
  schemaVersion: PersistenceSchemaVersion
}

export class AtomicJsonFile<T extends VersionedDocument> {
  private readonly directory: string
  private readonly filename: string
  private readonly schema: ZodType<T>
  private readonly schemaVersion: PersistenceSchemaVersion
  private verifiedFile?: VerifiedFileState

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
    let fileStat: { size: number; mtimeMs: number }
    try {
      text = await readFile(this.path, 'utf8')
      const info = await stat(this.path)
      fileStat = { size: info.size, mtimeMs: info.mtimeMs }
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        this.verifiedFile = { exists: false }
        return { ok: true, value: defaultValue }
      }
      this.verifiedFile = undefined
      return { ok: false, error: readFailure(error) }
    }

    let document: unknown
    try {
      document = JSON.parse(text)
    } catch (cause) {
      this.verifiedFile = undefined
      return {
        ok: false,
        error: { code: 'corrupt', message: 'Persisted data is not valid JSON.', cause }
      }
    }

    if (!isRecord(document) || !isSchemaVersion(document.schemaVersion)) {
      this.verifiedFile = undefined
      return {
        ok: false,
        error: { code: 'corrupt', message: 'Persisted data has no valid schema version.' }
      }
    }
    if (!isCurrentSchemaVersion(document.schemaVersion, this.schemaVersion)) {
      this.verifiedFile = undefined
      return {
        ok: false,
        error: {
          code: 'incompatible',
          message: 'Persisted data uses an unsupported schema version.'
        }
      }
    }

    const result = this.schema.safeParse(document)
    if (!result.success) {
      this.verifiedFile = undefined
      return {
        ok: false,
        error: {
          code: 'invalid',
          message:
            'This version of Cubit cannot read the saved data. It is damaged or from another version. Return to the version that saved it, or reset all saved data in Settings.',
          cause: result.error
        }
      }
    }
    this.verifiedFile = { exists: true, size: fileStat.size, mtimeMs: fileStat.mtimeMs }
    return { ok: true, value: result.data }
  }

  async write(document: T, options?: AtomicWriteOptions): Promise<PersistenceResult<void>> {
    const savedDocument = {
      ...document,
      savedAt: new Date().toISOString(),
      schemaVersion: this.schemaVersion
    }
    if (!options?.skipValidation) {
      const { error: cause } = this.schema.safeParse(savedDocument)
      if (cause) {
        return {
          ok: false,
          error: { code: 'invalid', message: 'Refusing to write an invalid document.', cause }
        }
      }
    }

    try {
      const existingVersionError = await this.verifyExistingVersion()
      if (existingVersionError) return { ok: false, error: existingVersionError }
      await writeFileAtomically(this.path, JSON.stringify(savedDocument))
      const info = await stat(this.path).catch(() => undefined)
      this.verifiedFile = info
        ? { exists: true, size: info.size, mtimeMs: info.mtimeMs }
        : undefined
      return { ok: true, value: undefined }
    } catch (cause) {
      this.verifiedFile = undefined
      return {
        ok: false,
        error: { code: 'write_failed', message: 'Could not save persisted data.', cause }
      }
    }
  }

  private get path(): string {
    return join(this.directory, this.filename)
  }

  private async verifyExistingVersion(): Promise<PersistenceError | undefined> {
    if (this.verifiedFile) {
      try {
        const info = await stat(this.path)
        if (
          this.verifiedFile.exists &&
          info.size === this.verifiedFile.size &&
          info.mtimeMs === this.verifiedFile.mtimeMs
        ) {
          return undefined
        }
      } catch (error) {
        if (errorCode(error) === 'ENOENT' && !this.verifiedFile.exists) {
          return undefined
        }
      }
      this.verifiedFile = undefined
    }
    return this.getExistingVersionError()
  }

  private async getExistingVersionError(): Promise<PersistenceError | undefined> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      return errorCode(error) === 'ENOENT' ? undefined : readFailure(error)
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
    } catch (cause) {
      return { code: 'corrupt', message: 'Persisted data is not valid JSON.', cause }
    }
  }
}

function readFailure(cause: unknown): PersistenceError {
  return { code: 'read_failed', message: 'Could not read persisted data.', cause }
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
