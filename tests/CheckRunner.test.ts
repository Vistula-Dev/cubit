import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { CheckRunner } from '../src/main/checks/CheckRunner.ts'

test('runs checks in order-sensitive shell mode and captures evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-check-'))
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

test('cancelling a check stops its shell and prevents later checks from starting', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-check-cancel-'))
  const controller = new AbortController()
  try {
    const runner = new CheckRunner()
    const running = runner.run(
      { id: crypto.randomUUID(), name: 'Wait', script: 'node -e "setTimeout(() => {}, 60000)"' },
      directory,
      controller.signal
    )
    await delay(100)
    const cancelledAt = Date.now()
    controller.abort()
    assert.equal((await running).outcome, 'cancelled')
    assert.ok(Date.now() - cancelledAt < 5000, 'Cancellation must stop the child process promptly')
    const pending = await runner.run(
      { id: crypto.randomUUID(), name: 'Pending', script: 'node -e "process.exit(9)"' },
      directory,
      controller.signal
    )
    assert.equal(pending.outcome, 'cancelled')
    assert.equal(pending.exitCode, null)
  } finally {
    controller.abort()
    await rm(directory, { recursive: true, force: true })
  }
})
