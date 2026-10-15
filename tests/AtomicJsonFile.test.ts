import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { z } from 'zod'
import { AtomicJsonFile } from '../src/main/persistence/AtomicJsonFile.ts'

test('atomically saves validated documents and preserves corrupt data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-'))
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
    const directory = await mkdtemp(join(tmpdir(), 'ai-agile-'))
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
