import { UserFacingError } from '../src/main/UserFacingError.ts'
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { IPty } from 'node-pty'
import { TerminalService } from '../src/main/terminal/TerminalService.ts'
import type { TerminalEvent, TerminalScope } from '../src/shared/terminal.ts'

interface FakeShell {
  writes: string[]
  sizes: number[][]
  clears: number
  killed: boolean
  data: (data: string) => void
  exit: (event: { exitCode: number }) => void
}

test('GitHub sign-in opens the fixed interactive CLI login without a Project and can be cancelled', async () => {
  let killed = false
  let output: ((data: string) => void) | undefined
  const events: TerminalEvent[] = []
  const homeDirectory = await realpath(homedir())
  const service = new TerminalService(
    async () => {
      throw new Error('Sign-in must not require a Project.')
    },
    (event) => events.push(event),
    (file, args, options) => {
      assert.equal(file, 'gh')
      assert.deepEqual(args, ['auth', 'login', '--hostname', 'github.com', '--web'])
      assert.equal(options?.cwd, homeDirectory)
      return {
        onData: (listener: (data: string) => void) => {
          output = listener
        },
        onExit: () => undefined,
        kill: () => {
          killed = true
        }
      } as unknown as IPty
    },
    async () => {
      throw new Error('Sign-in must not start a shell.')
    }
  )
  assert.equal((await service.request({ action: 'githubSignIn', command: 'other' })).ok, false)
  const reply = await service.request({ action: 'githubSignIn' })
  assert.ok(reply.ok && reply.sessionId)
  if (!reply.ok || !reply.sessionId) return
  try {
    output?.('Enter the code in your browser')
    assert.equal(events.length, 0)
    await service.request({ action: 'attach', sessionId: reply.sessionId })
    assert.equal(events[0]?.data, 'Enter the code in your browser')
    await service.request({ action: 'close', sessionId: reply.sessionId })
    assert.equal(killed, true)
  } finally {
    service.closeAll()
  }
})

test('interactive terminals pass raw input and output, preserve startup output, resize, exit and close independently', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-terminal-'))
  const events: TerminalEvent[] = []
  const children: FakeShell[] = []
  const openedScopes: TerminalScope[] = []
  const profiles = [
    { id: 'first', name: 'First', executable: 'first-shell', args: [] },
    { id: 'second', name: 'Second', executable: 'second-shell', args: ['-l'] }
  ]
  const spawnTerminal: typeof import('node-pty').spawn = (file, args, options) => {
    const child: FakeShell = {
      writes: [],
      sizes: [],
      clears: 0,
      killed: false,
      data: () => undefined,
      exit: () => undefined
    }
    children.push(child)
    assert.equal(file, children.length === 1 ? 'first-shell' : 'second-shell')
    assert.deepEqual(args, children.length === 1 ? [] : ['-l'])
    assert.equal(options?.cwd, directory)
    assert.equal(options?.cols, children.length === 1 ? 83 : 120)
    assert.equal(options?.rows, children.length === 1 ? 19 : 35)
    assert.equal(options?.env?.TERM, 'xterm-256color')
    return {
      write: (data: string) => child.writes.push(data),
      clear: () => {
        child.clears++
      },
      resize: (cols: number, rows: number) => child.sizes.push([cols, rows]),
      kill: () => {
        child.killed = true
        child.exit({ exitCode: 0 })
      },
      onData: (listener: FakeShell['data']) => {
        child.data = listener
        return { dispose: () => undefined }
      },
      onExit: (listener: FakeShell['exit']) => {
        child.exit = listener
        return { dispose: () => undefined }
      }
    } as unknown as IPty
  }
  const service = new TerminalService(
    async (scope) => {
      openedScopes.push(scope)
      return directory
    },
    (event) => events.push(event),
    spawnTerminal,
    async () => profiles
  )
  const scope: TerminalScope = { projectId: randomUUID(), workItemId: null }
  try {
    const shells = await service.request({ action: 'shells' })
    assert.deepEqual(shells, { ok: true, shells: profiles.map(({ id, name }) => ({ id, name })) })
    const first = await service.request({ action: 'open', scope, columns: 83, rows: 19 })
    assert.ok(first.ok && first.sessionId)
    if (!first.ok || !first.sessionId) return
    assert.equal(first.workingDirectory, await realpath(directory))
    assert.deepEqual(openedScopes, [scope])
    assert.deepEqual(children[0].writes, [])
    children[0].data('shell startup\r\n$ ')
    assert.equal(events.length, 0)
    await service.request({ action: 'attach', sessionId: first.sessionId })
    assert.equal(events[0].data, 'shell startup\r\n$ ')
    for (const data of [
      'cd ..\r',
      '\u001b[A',
      '\u0003',
      'vim /outside/file\r',
      '\u001b[200~pasted\ntext\u001b[201~'
    ]) {
      assert.equal(
        (await service.request({ action: 'input', sessionId: first.sessionId, data })).ok,
        true
      )
      assert.equal(children[0].writes.at(-1), data)
    }
    children[0].data('\u001b[2Jraw\noutput')
    assert.equal(events.at(-1)?.data, '\u001b[2Jraw\noutput')
    assert.equal(events.at(-1)?.finished, false)
    await service.request({ action: 'resize', sessionId: first.sessionId, columns: 80, rows: 30 })
    assert.deepEqual(children[0].sizes, [[80, 30]])
    const writesBeforeClear = [...children[0].writes]
    assert.equal((await service.request({ action: 'clear', sessionId: first.sessionId })).ok, true)
    assert.equal(children[0].clears, 1)
    assert.deepEqual(children[0].writes, writesBeforeClear)
    const secondScope = { ...scope, workItemId: randomUUID() }
    const second = await service.request({
      action: 'open',
      scope: secondScope,
      shellId: 'second',
      columns: 120,
      rows: 35
    })
    assert.ok(second.ok && second.sessionId)
    if (!second.ok || !second.sessionId) return
    assert.deepEqual(openedScopes.at(-1), secondScope)
    children[1].data('last output')
    children[1].exit({ exitCode: 2 })
    await service.request({ action: 'attach', sessionId: second.sessionId })
    assert.equal(events.at(-1)?.finished, true)
    assert.match(events.at(-1)?.data ?? '', /last output.*terminal exited 2/s)
    assert.equal(
      (await service.request({ action: 'input', sessionId: second.sessionId, data: 'x' })).ok,
      false
    )
    assert.equal(
      (await service.request({ action: 'clear', sessionId: second.sessionId })).ok,
      false
    )
    await service.request({ action: 'close', sessionId: second.sessionId })
    assert.equal(children[0].killed, false)
    service.closeAll()
    assert.equal(children[0].killed, true)
    assert.equal(
      (await service.request({ action: 'input', sessionId: first.sessionId, data: 'x' })).ok,
      false
    )
  } finally {
    service.closeAll()
    await rm(directory, { recursive: true, force: true })
  }
})

test('terminal boundaries reject malformed requests and unavailable shells, and return startup errors', async () => {
  let resolved = false
  const service = new TerminalService(
    async () => {
      resolved = true
      throw new UserFacingError('Repository missing.')
    },
    () => undefined,
    undefined,
    async () => [{ id: 'shell', name: 'Shell', executable: '/shell', args: [] }]
  )
  assert.equal(
    (await service.request({ action: 'open', scope: { projectId: 'bad', workItemId: null } })).ok,
    false
  )
  const scope = { projectId: randomUUID(), workItemId: null }
  assert.equal(
    (await service.request({ action: 'open', scope, shellId: 'missing', columns: 80, rows: 24 }))
      .ok,
    false
  )
  assert.equal(resolved, false)
  assert.deepEqual(await service.request({ action: 'open', scope, columns: 80, rows: 24 }), {
    ok: false,
    error: 'Repository missing.'
  })
  assert.equal(
    (await service.request({ action: 'resize', sessionId: randomUUID(), columns: 0, rows: 20 })).ok,
    false
  )
  assert.equal(
    (await service.request({ action: 'execute', sessionId: randomUUID(), command: 'echo x' })).ok,
    false
  )
})

test('closing all terminals also cancels shells still starting', async () => {
  let resolveShells!: (
    profiles: { id: string; name: string; executable: string; args: string[] }[]
  ) => void
  let spawned = false
  const service = new TerminalService(
    async () => process.cwd(),
    () => undefined,
    () => {
      spawned = true
      throw new Error('Unexpected spawn.')
    },
    () =>
      new Promise((resolve) => {
        resolveShells = resolve
      })
  )
  const opening = service.request({
    action: 'open',
    scope: { projectId: randomUUID(), workItemId: null },
    columns: 80,
    rows: 24
  })
  service.closeAll()
  resolveShells([{ id: 'shell', name: 'Shell', executable: '/shell', args: [] }])
  assert.deepEqual(await opening, { ok: false, error: 'Terminal startup was cancelled.' })
  assert.equal(spawned, false)
})
