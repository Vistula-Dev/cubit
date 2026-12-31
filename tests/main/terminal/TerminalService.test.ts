import { UserFacingError } from '../../../src/main/UserFacingError.ts'
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { IPty } from 'node-pty'
import { TerminalService, type TerminalTarget } from '../../../src/main/terminal/TerminalService.ts'
import type {
  TerminalEvent,
  TerminalSessionInfo,
  TerminalScope
} from '../../../src/shared/terminal.ts'
import { waitFor } from '../../support/waitFor.ts'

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
  assert.ok(reply.ok)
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
  const refreshes: unknown[] = []
  const service = new TerminalService(
    async (scope) => {
      openedScopes.push(scope)
      return directory
    },
    (event) => events.push(event),
    spawnTerminal,
    async (options) => {
      refreshes.push(options?.refresh)
      return profiles
    }
  )
  const scope: TerminalScope = { projectId: randomUUID(), workItemId: null }
  try {
    const shells = await service.request({ action: 'shells' })
    assert.deepEqual(shells, { ok: true, shells: profiles.map(({ id, name }) => ({ id, name })) })
    assert.deepEqual(refreshes, [true])
    const first = await service.request({ action: 'open', scope, columns: 83, rows: 19 })
    assert.ok(first.ok)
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
    await waitFor(() => events.at(-1)?.data === '\u001b[2Jraw\noutput')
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
    assert.ok(second.ok)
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

function createTarget(): {
  target: TerminalTarget
  events: TerminalEvent[]
  destroyListeners: Set<() => void>
  destroy: () => void
} {
  const events: TerminalEvent[] = []
  const destroyListeners = new Set<() => void>()
  let destroyed = false
  const target: TerminalTarget = {
    send: (event) => events.push(event),
    isDestroyed: () => destroyed,
    onDestroyed: (listener) => {
      destroyListeners.add(listener)
      return () => {
        destroyListeners.delete(listener)
      }
    }
  }
  return {
    target,
    events,
    destroyListeners,
    destroy: () => {
      destroyed = true
      for (const listener of [...destroyListeners]) listener()
    }
  }
}

test('coalesces 1,000 rapid small chunks and flushes immediately at the 64 KB cap without dropping or reordering bytes', async () => {
  let onDataListener: ((data: string) => void) | undefined
  let onExitListener: ((event: { exitCode: number }) => void) | undefined
  const attached = createTarget()
  const unattached = createTarget()
  const service = new TerminalService(
    async () => process.cwd(),
    undefined,
    () =>
      ({
        write: () => undefined,
        clear: () => undefined,
        resize: () => undefined,
        kill: () => undefined,
        onData: (listener: (data: string) => void) => {
          onDataListener = listener
          return { dispose: () => undefined }
        },
        onExit: (listener: (event: { exitCode: number }) => void) => {
          onExitListener = listener
          return { dispose: () => undefined }
        }
      }) as unknown as IPty,
    async () => [{ id: 'shell', name: 'Shell', executable: '/shell', args: [] }],
    { flushIntervalMs: 16, flushByteLimit: 64 * 1024 }
  )
  try {
    const opened = await service.request({
      action: 'open',
      scope: { projectId: randomUUID(), workItemId: null },
      columns: 80,
      rows: 24
    })
    assert.ok(opened.ok)
    await service.request({ action: 'attach', sessionId: opened.sessionId }, attached.target)

    // 1,000 rapid small chunks (< 64 KB total) coalesce into a single batched delivery.
    const expectedSmall: string[] = []
    for (let i = 0; i < 1_000; i++) {
      const chunk = `chunk-${i}\n`
      expectedSmall.push(chunk)
      onDataListener?.(chunk)
    }
    assert.equal(attached.events.length, 0)
    await waitFor(() => attached.events.length > 0)
    assert.equal(attached.events.length, 1)
    assert.equal(attached.events[0].data, expectedSmall.join(''))
    assert.equal(attached.events[0].finished, false)
    assert.equal(unattached.events.length, 0)

    // Exceeding the 64 KB cap flushes synchronously without waiting for the timer.
    const beforeLarge = attached.events.length
    const expectedLarge: string[] = []
    for (let i = 0; i < 100; i++) {
      const chunk = `${String(i).padStart(3, '0')}:${'x'.repeat(1020)}`
      expectedLarge.push(chunk)
      onDataListener?.(chunk)
    }
    assert.ok(attached.events.length > beforeLarge)
    await waitFor(() => {
      const combined = attached.events
        .slice(beforeLarge)
        .map((event) => event.data)
        .join('')
      return combined.length === expectedLarge.join('').length
    })
    const combinedLarge = attached.events
      .slice(beforeLarge)
      .map((event) => event.data)
      .join('')
    assert.equal(combinedLarge, expectedLarge.join(''))
    assert.ok(attached.events.length - beforeLarge <= 3)

    // Exit flushes any buffered chunks together with the exit marker immediately.
    const beforeExit = attached.events.length
    onDataListener?.('final-line')
    onExitListener?.({ exitCode: 0 })
    assert.equal(attached.events.length, beforeExit + 1)
    assert.equal(attached.events.at(-1)?.finished, true)
    assert.match(attached.events.at(-1)?.data ?? '', /^final-line\r\n\[terminal exited 0\]\r\n$/)
  } finally {
    service.closeAll()
  }
})

test('routes events only to attached windows and cleans up listeners when targets destroy or sessions close', async () => {
  const disposals: { data: number; exit: number }[] = []
  const dataListeners: ((data: string) => void)[] = []
  const service = new TerminalService(
    async () => process.cwd(),
    undefined,
    () => {
      const counts = { data: 0, exit: 0 }
      disposals.push(counts)
      return {
        write: () => undefined,
        clear: () => undefined,
        resize: () => undefined,
        kill: () => undefined,
        onData: (listener: (data: string) => void) => {
          dataListeners.push(listener)
          return {
            dispose: () => {
              counts.data++
            }
          }
        },
        onExit: () => ({
          dispose: () => {
            counts.exit++
          }
        })
      } as unknown as IPty
    },
    async () => [{ id: 'shell', name: 'Shell', executable: '/shell', args: [] }],
    { flushIntervalMs: 12 }
  )
  const windowA = createTarget()
  const windowB = createTarget()
  try {
    const first = await service.request({
      action: 'open',
      scope: { projectId: randomUUID(), workItemId: null },
      columns: 80,
      rows: 24
    })
    assert.ok(first.ok)
    await service.request({ action: 'attach', sessionId: first.sessionId }, windowA.target)
    assert.equal(windowA.destroyListeners.size, 1)

    // Output goes only to windowA, never to unattached windowB.
    dataListeners[0]('hello-a')
    await waitFor(() => windowA.events.length === 1)
    assert.equal(windowA.events[0].data, 'hello-a')
    assert.equal(windowB.events.length, 0)

    // Attaching windowB delivers subsequent output to both; destroying windowA stops delivery to windowA.
    await service.request({ action: 'attach', sessionId: first.sessionId }, windowB.target)
    windowA.destroy()
    assert.equal(windowA.destroyListeners.size, 0)
    dataListeners[0]('after-a-closed')
    await waitFor(() => windowB.events.length === 1)
    assert.equal(windowA.events.length, 1)
    assert.equal(windowB.events[0].data, 'after-a-closed')

    // Closing session disposes node-pty onData/onExit listeners and removes target destroy listeners.
    await service.request({ action: 'close', sessionId: first.sessionId })
    assert.deepEqual(disposals[0], { data: 1, exit: 1 })
    assert.equal(windowB.destroyListeners.size, 0)

    // Pre-attach bounded ring buffer caps retained data at 1 MB and closeAll disposes listeners.
    const second = await service.request({
      action: 'open',
      scope: { projectId: randomUUID(), workItemId: null },
      columns: 80,
      rows: 24
    })
    assert.ok(second.ok)
    const block = 'b'.repeat(4096)
    for (let i = 0; i < 300; i++) dataListeners[1](block)
    dataListeners[1]('TAIL_OK')
    const windowC = createTarget()
    await service.request({ action: 'attach', sessionId: second.sessionId }, windowC.target)
    assert.equal(windowC.events.length, 1)
    assert.equal(windowC.events[0].data.length, 1_000_000)
    assert.ok(windowC.events[0].data.endsWith('TAIL_OK'))

    service.closeAll()
    assert.deepEqual(disposals[1], { data: 1, exit: 1 })
    assert.equal(windowC.destroyListeners.size, 0)
  } finally {
    service.closeAll()
  }
})

test('tracks unattached terminals by owner and scope and isolates renderer crashes', async () => {
  const output: FakeShell['data'][] = []
  const killed: number[] = []
  const service = new TerminalService(
    async () => process.cwd(),
    undefined,
    () => {
      const index = output.length
      return {
        onData: (listener: FakeShell['data']) => {
          output.push(listener)
        },
        onExit: () => undefined,
        kill: () => killed.push(index)
      } as unknown as IPty
    },
    async () => [{ id: 'shell', name: 'Shell', executable: '/shell', args: [] }]
  )
  const projectId = randomUUID()
  const workItemId = randomUUID()
  const states: string[][] = []
  const first = {
    windowId: 1,
    send: () => undefined,
    sendSessions: (sessions: TerminalSessionInfo[]) => states.push(sessions.map((s) => s.state))
  }
  const second = { windowId: 2, send: () => undefined }
  const open = { action: 'open', scope: { projectId, workItemId }, columns: 80, rows: 24 } as const
  assert.ok((await service.request(open, first)).ok)
  assert.ok((await service.request({ ...open, scope: { projectId, workItemId: null } }, second)).ok)
  assert.ok((await service.request({ action: 'githubSignIn' }, second)).ok)
  output[0]('\x1b]133;C;cubit=pnpm dev\x07')
  assert.equal(service.list({ workItemId })[0].command, 'pnpm dev')
  output[0]('\x1b]133;A\x07')
  assert.deepEqual(states, [['unknown'], ['busy'], ['idle']])
  assert.equal(service.list({ projectId }).length, 2)
  const reply = await service.request({ action: 'list' }, second)
  assert.ok(reply.ok)
  assert.deepEqual(
    reply.sessions.map((s) => s.windowId),
    [2]
  )
  const starting = service.request(open, first)
  service.closeWindow(1)
  assert.equal((await starting).ok, false)
  assert.deepEqual(killed, [0])
  output[1]('\x1b]133;C\x07')
  assert.equal(service.list({ projectId })[0].state, 'busy')
  service.closeWindow(2)
  assert.deepEqual(killed, [0, 1, 2])
})

test('reports open and past terminals that started inside a folder', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'cubit-terminal-inside-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const nested = join(root, 'worktree', 'src')
  await mkdir(nested, { recursive: true })
  let exit: ((event: { exitCode: number }) => void) | undefined
  const service = new TerminalService(
    async () => nested,
    () => undefined,
    () =>
      ({
        onData: () => undefined,
        onExit: (listener: (event: { exitCode: number }) => void) => {
          exit = listener
        },
        kill: () => undefined
      }) as unknown as IPty,
    async () => [{ id: 'shell', name: 'Shell', executable: 'shell', args: [] }]
  )
  t.after(() => service.closeAll())
  const worktree = join(root, 'worktree')
  assert.deepEqual(service.usageInside(worktree), { open: false, lastOpenedAt: null })

  const open = async (): Promise<string> => {
    const reply = await service.request({
      action: 'open',
      scope: { projectId: randomUUID(), workItemId: null },
      columns: 80,
      rows: 24
    })
    assert.ok(reply.ok)
    return reply.sessionId
  }
  const before = new Date().toISOString()
  const sessionId = await open()
  const used = service.usageInside(worktree)
  assert.equal(used.open, true)
  assert.ok(used.lastOpenedAt && used.lastOpenedAt >= before)
  if (process.platform === 'win32')
    assert.equal(service.usageInside(worktree.toUpperCase()).open, true)
  assert.equal(service.usageInside(join(root, 'work')).open, false)

  await service.request({ action: 'close', sessionId })
  assert.deepEqual(service.usageInside(worktree), {
    open: false,
    lastOpenedAt: used.lastOpenedAt
  })

  await open()
  exit?.({ exitCode: 0 })
  assert.equal(service.usageInside(worktree).open, false)
})
