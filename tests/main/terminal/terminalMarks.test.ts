import { strict as assert } from 'node:assert'
import test from 'node:test'
import { terminalMarks } from '../../../src/main/terminal/terminalMarks.ts'

test('reads prompt, command and title across every chunk boundary', () => {
  const initial = { state: 'unknown', title: '' } as const
  const data = '\x1b]133;A\x07PS> \x1b]0;server\x1b\\\x1b]133;C;cubit=pnpm dev\x07'
  for (let i = 0; i <= data.length; i++) {
    const read = terminalMarks()
    const busy = read(data.slice(i), read(data.slice(0, i), initial))
    assert.deepEqual(busy, { state: 'busy', title: 'server', command: 'pnpm dev' })
    assert.deepEqual(read('\x1b]133;A\x07', busy), {
      state: 'idle',
      title: 'server',
      command: undefined
    })
  }
})
test('titles alone leave activity unknown and plain command marks clear stale names', () => {
  const read = terminalMarks()
  const titled = read('\x1b]2;cmd\x07', { state: 'unknown', title: '' })
  assert.deepEqual(titled, { state: 'unknown', title: 'cmd' })
  assert.deepEqual(read('\x1b]133;C\x07', { ...titled, command: 'old' }), {
    state: 'busy',
    title: 'cmd',
    command: undefined
  })
})
