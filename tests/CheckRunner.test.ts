import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { CheckRunner } from '../src/main/checks/CheckRunner.ts'

test('runs checks in order-sensitive shell mode and captures evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-check-'))
  const runner = new CheckRunner()
  const script =
    "node -e \"process.exit(7)\"\nnode -e \"require('fs').writeFileSync('should-not-exist', 'bad')\""
  try {
    const result = await runner.run(
      { id: crypto.randomUUID(), name: 'Fails early', script },
      directory
    )
    assert.equal(result.outcome, 'fail')
    assert.equal(result.exitCode, 7)
    assert.equal(result.command, script)
    assert.equal(result.workingDirectory, directory)
    await assert.rejects(readFile(join(directory, 'should-not-exist')))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
