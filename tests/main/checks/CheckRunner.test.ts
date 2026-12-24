import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { CheckRunner, redactSecrets } from '../../../src/main/checks/CheckRunner.ts'
import { waitFor } from '../../support/waitFor.ts'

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
      {
        id: crypto.randomUUID(),
        name: 'Wait',
        script: `node -e "require('fs').writeFileSync('started', ''); setTimeout(() => {}, 60000)"`
      },
      directory,
      controller.signal
    )
    await waitFor(() => existsSync(join(directory, 'started')))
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

test('redactSecrets compiles a single escaped pattern with longest-match priority and skips non-secret vars', () => {
  const env: NodeJS.ProcessEnv = {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    COMSPEC: 'C:\\Windows\\system32\\cmd.exe',
    SHORT_VAL: '1234567',
    EMPTY_VAL: '',
    SECRET_PREFIX: 'secret-token',
    SECRET_FULL: 'secret-token-extended',
    SECRET_DUP: 'secret-token-extended',
    REGEX_SECRET: 'tok[a-z]+(1|2).$^*?\\end'
  }
  const input =
    'path=/usr/local/bin:/usr/bin:/bin short=1234567 full=secret-token-extended base=secret-token regex=tok[a-z]+(1|2).$^*?\\end'
  const redacted = redactSecrets(input, env)
  assert.equal(
    redacted,
    'path=/usr/local/bin:/usr/bin:/bin short=1234567 full=[REDACTED] base=[REDACTED] regex=[REDACTED]'
  )
  assert.equal(redactSecrets('', env), '')
  assert.equal(redactSecrets('plain text', { PATH: '/usr/local/bin' }), 'plain text')
})

test('CheckRunner retains the latest 1 MB of chunked output and redacts secrets from stdout and stderr', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-check-output-'))
  const secretKey = 'CUBIT_TEST_CHECK_SECRET'
  const secretValue = 'super-secret-value-987654321'
  process.env[secretKey] = secretValue
  try {
    const runner = new CheckRunner()
    const script =
      "node -e \"const chunk = 'x'.repeat(4096); for (let i = 0; i < 300; i++) process.stdout.write(chunk); process.stdout.write(process.env.CUBIT_TEST_CHECK_SECRET + 'END_OUT'); process.stderr.write('err:' + process.env.CUBIT_TEST_CHECK_SECRET)\""
    const result = await runner.run(
      { id: crypto.randomUUID(), name: 'Large output', script },
      directory
    )
    assert.equal(result.outcome, 'pass')
    assert.ok(result.stdout.length <= 1_000_000)
    assert.ok(result.stdout.endsWith('[REDACTED]END_OUT'))
    assert.equal(result.stdout.includes(secretValue), false)
    assert.equal(result.stderr, 'err:[REDACTED]')
  } finally {
    delete process.env[secretKey]
    await rm(directory, { recursive: true, force: true })
  }
})
