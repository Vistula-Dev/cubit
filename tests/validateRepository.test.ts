import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import { validateRepository } from '../src/main/repository/validateRepository.ts'

const execFileAsync = promisify(execFile)

test('requires an existing Git working directory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-'))
  try {
    assert.ok(await validateRepository(directory))
    await execFileAsync('git', ['init', directory])
    assert.equal(await validateRepository(directory), null)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
