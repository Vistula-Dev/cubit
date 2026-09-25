import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { IPty } from 'node-pty'
import { TerminalService } from '../src/main/terminal/TerminalService.ts'
import type { TerminalEvent } from '../src/shared/terminal.ts'

test('keeps terminal commands in the Work Item Workspace and streams output', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-terminal-'))
  const childDirectory = join(directory, 'child')
  await mkdir(childDirectory)
  const events: TerminalEvent[] = []
  const writes: string[] = []
  let commandMarker: string | undefined
  let dataListener: ((data: string) => void) | undefined
  let shellStarts = 0
  const spawnTerminal: typeof import('node-pty').spawn = () => {
    shellStarts++
    let exitListener: ((event: { exitCode: number; signal?: number }) => void) | undefined
    const terminal = {
      clear: () => undefined,
      cols: 100,
      handleFlowControl: false,
      kill: () => exitListener?.({ exitCode: 0 }),
      onData: (listener: (data: string) => void) => {
        dataListener = listener
        return { dispose: () => undefined }
      },
      onExit: (listener: (event: { exitCode: number; signal?: number }) => void) => {
        exitListener = listener
        return { dispose: () => undefined }
      },
      pause: () => undefined,
      pid: 1,
      process: 'shell',
      resize: () => undefined,
      resume: () => undefined,
      rows: 24,
      write: (data: string | Buffer) => {
        const text = data.toString()
        writes.push(text)
        const readyMarker = text.match(/__AI_AGILE_READY_[a-f0-9]+__/u)?.[0]
        if (readyMarker) queueMicrotask(() => dataListener?.(`\u001b[2J${readyMarker}\r\n`))
        commandMarker = text.match(/__AI_AGILE_DONE_[a-f0-9]+__:/u)?.[0] ?? commandMarker
      }
    } satisfies IPty
    return terminal
  }
  const finishCommand = (data: string, exitCode = 0): void => {
    assert.ok(commandMarker)
    dataListener?.(`hidden wrapper\r\n${data}${commandMarker}${exitCode}\r\n `)
    commandMarker = undefined
  }
  const service = new TerminalService(
    async () => directory,
    (event) => events.push(event),
    spawnTerminal
  )
  try {
    const opened = await service.request({ action: 'open', workItemId: crypto.randomUUID() })
    assert.equal(opened.ok, true)
    if (!opened.ok || !opened.sessionId) return
    const changed = await service.request({
      action: 'execute',
      sessionId: opened.sessionId,
      command: 'cd child'
    })
    assert.equal(changed.ok, true)
    assert.equal(changed.ok && changed.workingDirectory, childDirectory)
    events.length = 0
    assert.equal(
      (
        await service.request({
          action: 'execute',
          sessionId: opened.sessionId,
          command: 'vim inside.txt'
        })
      ).ok,
      true
    )
    assert.match(writes.at(-1) ?? '', /vim inside\.txt/)
    assert.equal(
      (
        await service.request({
          action: 'input',
          sessionId: opened.sessionId,
          data: ':q!\r'
        })
      ).ok,
      true
    )
    assert.equal(writes.at(-1), ':q!\r')
    finishCommand(childDirectory)
    assert.match(events.map(({ data }) => data).join(''), /child/)
    assert.equal(
      events
        .map(({ data }) => data)
        .join('')
        .includes('\u001b[2J'),
      false
    )
    assert.equal(events.at(-1)?.finished, true)

    events.length = 0
    assert.equal(
      (
        await service.request({
          action: 'execute',
          sessionId: opened.sessionId,
          command: 'echo saved > result.txt'
        })
      ).ok,
      true
    )
    assert.match(writes.at(-1) ?? '', /echo saved > result\.txt/)
    finishCommand('saved\r\n')

    events.length = 0
    assert.equal(
      (
        await service.request({
          action: 'execute',
          sessionId: opened.sessionId,
          command: 'more TASK.md'
        })
      ).ok,
      true
    )
    finishCommand('paged output\r\n')
    assert.equal(events.at(-1)?.finished, true)
    assert.equal(shellStarts, 1)

    assert.equal(
      (
        await service.request({
          action: 'execute',
          sessionId: opened.sessionId,
          command: 'cd ..'
        })
      ).ok,
      true
    )
    assert.equal(
      (
        await service.request({
          action: 'execute',
          sessionId: opened.sessionId,
          command: 'cd ..'
        })
      ).ok,
      false
    )
    assert.equal(
      (
        await service.request({
          action: 'execute',
          sessionId: opened.sessionId,
          command: `node "${join(tmpdir(), 'outside.js')}"`
        })
      ).ok,
      false
    )
  } finally {
    service.closeAll()
    await rm(directory, { recursive: true, force: true })
  }
})
