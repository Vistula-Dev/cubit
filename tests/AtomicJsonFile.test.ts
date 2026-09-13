import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

    const olderDocument = { ...document, schemaVersion: { major: 1, minor: 0 } }
    assert.deepEqual(await file.write(olderDocument), { ok: true, value: undefined })
    assert.deepEqual(
      JSON.parse(await readFile(join(directory, 'projects.json'), 'utf8')).schemaVersion,
      schemaVersion
    )

    await writeFile(
      join(directory, 'projects.json'),
      JSON.stringify({ ...document, schemaVersion: { major: 1, minor: 0 } })
    )
    assert.equal((await file.read(document)).ok, true)

    await writeFile(
      join(directory, 'projects.json'),
      JSON.stringify({ ...document, schemaVersion: { major: 1, minor: 2 } })
    )
    assert.equal((await file.read(document)).ok, true)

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
