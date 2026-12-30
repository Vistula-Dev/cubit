import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { z } from 'zod'
import { AtomicJsonFile } from '../../../src/main/persistence/AtomicJsonFile.ts'

test('atomically saves validated documents and preserves corrupt data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-'))
  const schemaVersion = { major: 1, minor: 1 }
  const documentSchema = z.object({
    schemaVersion: z.object({ major: z.number(), minor: z.number() }),
    savedAt: z.iso.datetime().optional(),
    projects: z.array(z.string())
  })
  const file = new AtomicJsonFile(directory, 'projects.json', documentSchema, schemaVersion)
  const document = { schemaVersion, projects: [] }

  try {
    assert.deepEqual(await file.write(document), { ok: true, value: undefined })
    const savedDocument = JSON.parse(await readFile(join(directory, 'projects.json'), 'utf8'))
    assert.deepEqual(savedDocument.schemaVersion, schemaVersion)
    assert.match(savedDocument.savedAt, /^\d{4}-\d{2}-\d{2}T/)

    await writeFile(
      join(directory, 'projects.json'),
      JSON.stringify({ ...document, schemaVersion: { major: 1, minor: 0 } })
    )
    assert.equal((await file.read(document)).ok, false)

    await writeFile(
      join(directory, 'projects.json'),
      JSON.stringify({ ...document, schemaVersion: { major: 1, minor: 2 } })
    )
    assert.equal((await file.read(document)).ok, false)

    assert.equal((await file.write(document)).ok, false)
    assert.deepEqual(
      JSON.parse(await readFile(join(directory, 'projects.json'), 'utf8')).schemaVersion,
      { major: 1, minor: 2 }
    )

    const path = join(directory, 'projects.json')
    await writeFile(path, '{bad json')
    assert.equal((await file.read(document)).ok, false)
    assert.equal(await readFile(path, 'utf8'), '{bad json')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test(
  'retries Windows rename locks and preserves existing data when the lock persists',
  {
    skip: process.platform !== 'win32'
  },
  async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-'))
    const schemaVersion = { major: 1, minor: 1 }
    const schema = z.object({
      schemaVersion: z.object({ major: z.number(), minor: z.number() }),
      value: z.number()
    })
    const file = new AtomicJsonFile(directory, 'state.json', schema, schemaVersion)
    const rename = fs.rename
    try {
      assert.equal((await file.write({ schemaVersion, value: 1 })).ok, true)
      const lockedRename = context.mock.method(
        fs,
        'rename',
        async (...args: Parameters<typeof rename>) => {
          if (lockedRename.mock.callCount() < 2)
            throw Object.assign(new Error('Locked'), { code: 'EPERM' })
          return rename(...args)
        }
      )
      syncBuiltinESMExports()
      assert.equal((await file.write({ schemaVersion, value: 2 })).ok, true)
      assert.equal(lockedRename.mock.callCount(), 3)
      lockedRename.mock.mockImplementation(async () => {
        throw Object.assign(new Error('Locked'), { code: 'EPERM' })
      })
      const result = await file.write({ schemaVersion, value: 3 })
      assert.equal(result.ok, false)
      if (!result.ok) assert.equal(result.error.code, 'write_failed')
      assert.equal(lockedRename.mock.callCount(), 9)
      assert.deepEqual(await file.read({ schemaVersion, value: 0 }), {
        ok: true,
        value: { schemaVersion, value: 2 }
      })
      assert.deepEqual(await fs.readdir(directory), ['state.json'])
    } finally {
      context.mock.restoreAll()
      syncBuiltinESMExports()
      await rm(directory, { recursive: true, force: true })
    }
  }
)

test('skips re-reading and re-parsing the existing file on subsequent writes while catching external edits', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-atomic-noread-'))
  const schemaVersion = { major: 1, minor: 1 }
  const schema = z.object({
    schemaVersion: z.object({ major: z.number(), minor: z.number() }),
    savedAt: z.iso.datetime().optional(),
    count: z.number()
  })
  const file = new AtomicJsonFile(directory, 'state.json', schema, schemaVersion)
  const filePath = join(directory, 'state.json')
  try {
    assert.equal((await file.read({ schemaVersion, count: 0 })).ok, true)

    const readSpy = context.mock.method(fs, 'readFile')
    syncBuiltinESMExports()

    assert.equal((await file.write({ schemaVersion, count: 1 })).ok, true)
    assert.equal((await file.write({ schemaVersion, count: 2 })).ok, true)
    assert.equal((await file.write({ schemaVersion, count: 3 }, { skipValidation: true })).ok, true)
    assert.equal(readSpy.mock.callCount(), 0)

    // External incompatible write changes file size/mtime and is still caught.
    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: { major: 99, minor: 0 },
        count: 999,
        extra: 'external-modification'
      })
    )
    const refused = await file.write({ schemaVersion, count: 4 })
    assert.equal(refused.ok, false)
    if (!refused.ok) assert.equal(refused.error.code, 'incompatible')
    assert.equal(readSpy.mock.callCount(), 1)
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true })
  }
})
