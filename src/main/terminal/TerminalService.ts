import { randomUUID } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { spawn, type IPty } from 'node-pty'
import {
  terminalEventSchema,
  terminalReplySchema,
  terminalRequestSchema,
  type TerminalEvent,
  type TerminalReply
} from '../../shared/terminal.ts'

interface TerminalSession {
  columns: number
  commandMarker?: string
  discardInputEcho: boolean
  outputBuffer: string
  process?: IPty
  rootDirectory: string
  rows: number
  workItemId: string
  workingDirectory: string
}

type SpawnTerminal = typeof spawn

export class TerminalService {
  private readonly sessions = new Map<string, TerminalSession>()
  private readonly openDirectory: (workItemId: string) => Promise<string>
  private readonly emit: (event: TerminalEvent) => void
  private readonly spawnTerminal: SpawnTerminal

  constructor(
    openDirectory: (workItemId: string) => Promise<string>,
    emit: (event: TerminalEvent) => void,
    spawnTerminal: SpawnTerminal = spawn
  ) {
    this.openDirectory = openDirectory
    this.emit = emit
    this.spawnTerminal = spawnTerminal
  }

  async request(input: unknown): Promise<TerminalReply> {
    const parsed = terminalRequestSchema.safeParse(input)
    if (!parsed.success) return terminalReplySchema.parse({ ok: false, error: 'Invalid request.' })
    const request = parsed.data
    if (request.action === 'open') return this.open(request.workItemId)
    const session = this.sessions.get(request.sessionId)
    if (!session) return terminalReplySchema.parse({ ok: false, error: 'Terminal is closed.' })
    if (request.action === 'close') {
      this.sessions.delete(request.sessionId)
      session.process?.kill()
      return terminalReplySchema.parse({ ok: true })
    }
    if (request.action === 'input') {
      if (!session.process || !session.commandMarker)
        return terminalReplySchema.parse({ ok: false, error: 'No command is running.' })
      session.process.write(request.data)
      return terminalReplySchema.parse({ ok: true })
    }
    if (request.action === 'resize') {
      session.columns = request.columns
      session.rows = request.rows
      session.process?.resize(request.columns, request.rows)
      return terminalReplySchema.parse({ ok: true })
    }
    if (!session.process)
      return terminalReplySchema.parse({ ok: false, error: 'Terminal process has exited.' })
    if (session.commandMarker)
      return terminalReplySchema.parse({ ok: false, error: 'Command is running.' })
    const command = request.command.trim()
    if (!command) return terminalReplySchema.parse({ ok: true })
    const changedDirectory = await this.changeDirectory(request.sessionId, session, command)
    if (changedDirectory) return changedDirectory
    if (!commandStaysInsideWorkspace(command, session))
      return terminalReplySchema.parse({
        ok: false,
        error: 'This terminal only accepts commands that stay inside the Work Item Workspace.'
      })
    try {
      this.execute(session, command)
      return terminalReplySchema.parse({ ok: true })
    } catch (error) {
      session.commandMarker = undefined
      return this.failure(error)
    }
  }

  closeAll(): void {
    for (const session of this.sessions.values()) session.process?.kill()
    this.sessions.clear()
  }

  private async open(workItemId: string): Promise<TerminalReply> {
    const sessionId = randomUUID()
    try {
      const workingDirectory = await realpath(await this.openDirectory(workItemId))
      const session: TerminalSession = {
        columns: 100,
        discardInputEcho: false,
        outputBuffer: '',
        rootDirectory: workingDirectory,
        rows: 24,
        workItemId,
        workingDirectory
      }
      this.sessions.set(sessionId, session)
      await this.startShell(sessionId, session)
      return terminalReplySchema.parse({ ok: true, sessionId, workingDirectory })
    } catch (error) {
      const session = this.sessions.get(sessionId)
      this.sessions.delete(sessionId)
      session?.process?.kill()
      return this.failure(error)
    }
  }

  private async startShell(sessionId: string, session: TerminalSession): Promise<void> {
    const windows = process.platform === 'win32'
    const readyMarker = `__AI_AGILE_READY_${randomUUID().replaceAll('-', '')}__`
    const child = this.spawnTerminal(
      windows ? (process.env.ComSpec ?? 'cmd.exe') : (process.env.SHELL ?? '/bin/sh'),
      windows ? '/d /q /v:on' : ['-s'],
      {
        cols: session.columns,
        cwd: session.workingDirectory,
        env: { ...process.env, GIT_PAGER: 'cat', PAGER: 'cat' },
        name: 'xterm-256color',
        rows: session.rows
      }
    )
    session.process = child
    await new Promise<void>((resolveReady, rejectReady) => {
      let ready = false
      let startupOutput = ''
      const timeout = setTimeout(() => {
        if (ready) return
        child.kill()
        rejectReady(new Error('Terminal shell did not start.'))
      }, 5_000)
      child.onData((data) => {
        if (!ready) {
          startupOutput += data
          if (!startupOutput.includes(readyMarker)) return
          ready = true
          clearTimeout(timeout)
          resolveReady()
          return
        }
        if (this.sessions.get(sessionId) === session) this.handleOutput(sessionId, session, data)
      })
      child.onExit(({ exitCode }) => {
        if (session.process === child) session.process = undefined
        if (!ready) {
          clearTimeout(timeout)
          rejectReady(new Error('Terminal shell exited during startup.'))
          return
        }
        if (this.sessions.get(sessionId) !== session || !session.commandMarker) return
        session.commandMarker = undefined
        session.outputBuffer = ''
        this.output(sessionId, `\r\n[terminal exited ${exitCode}]\r\n`, true)
      })
      child.write(windows ? `prompt $S\r\necho ${readyMarker}\r\n` : `printf '${readyMarker}\\n'\n`)
    })
  }

  private async changeDirectory(
    sessionId: string,
    session: TerminalSession,
    command: string
  ): Promise<TerminalReply | undefined> {
    const match = command.match(/^cd(?:\s+\/d)?(?:\s+(.*?))?\s*$/i)
    if (!match) return undefined
    const path = unquote(match[1]?.trim() || '.')
    if (!path || /[;&|<>]/u.test(path))
      return terminalReplySchema.parse({ ok: false, error: 'Invalid directory.' })
    try {
      const workingDirectory = await realpath(resolve(session.workingDirectory, path))
      if (!isInside(session.rootDirectory, workingDirectory))
        return terminalReplySchema.parse({
          ok: false,
          error: 'This terminal only accepts commands that stay inside the Work Item Workspace.'
        })
      if (!(await stat(workingDirectory)).isDirectory())
        return terminalReplySchema.parse({ ok: false, error: 'Not a directory.' })
      session.workingDirectory = workingDirectory
      this.output(sessionId, `${workingDirectory}\r\n`, true)
      return terminalReplySchema.parse({ ok: true, workingDirectory })
    } catch (error) {
      return this.failure(error)
    }
  }

  private execute(session: TerminalSession, command: string): void {
    const marker = `__AI_AGILE_DONE_${randomUUID().replaceAll('-', '')}__:`
    session.commandMarker = marker
    session.discardInputEcho = true
    session.outputBuffer = ''
    if (process.platform === 'win32') {
      const commandLine = command.replace(/\r?\n/gu, ' & ')
      session.process?.write(
        `cd /d "${session.workingDirectory}" & ${commandLine} & echo ${marker}!errorlevel!\r\n`
      )
      return
    }
    const directory = session.workingDirectory.replaceAll("'", "'\\''")
    session.process?.write(
      `cd -- '${directory}' && { ${command}\n}; status=$?; printf '${marker}%s\\n' "$status"\n`
    )
  }

  private handleOutput(sessionId: string, session: TerminalSession, data: string): void {
    const marker = session.commandMarker
    if (!marker) return
    session.outputBuffer += data
    if (session.discardInputEcho) {
      const lineEnd = /\r\n|[\r\n]/u.exec(session.outputBuffer)
      if (!lineEnd) return
      session.outputBuffer = session.outputBuffer.slice(lineEnd.index + lineEnd[0].length)
      session.discardInputEcho = false
    }
    const completion = new RegExp(`${marker}(-?\\d+)(?=\\r|\\u001b\\[)`, 'u').exec(
      session.outputBuffer
    )
    if (!completion) {
      const safeLength = Math.max(0, session.outputBuffer.length - marker.length - 16)
      if (!safeLength) return
      this.output(sessionId, session.outputBuffer.slice(0, safeLength), false)
      session.outputBuffer = session.outputBuffer.slice(safeLength)
      return
    }
    const output = session.outputBuffer.slice(0, completion.index)
    const exitCode = Number.parseInt(completion[1], 10)
    session.commandMarker = undefined
    session.outputBuffer = ''
    if (output) this.output(sessionId, output, false)
    this.output(sessionId, `\r\n[exit ${Number.isNaN(exitCode) ? 1 : exitCode}]\r\n`, true)
  }

  private output(sessionId: string, data: string, finished: boolean): void {
    this.emit(terminalEventSchema.parse({ sessionId, data: data.slice(-1_000_000), finished }))
  }

  private failure(error: unknown): TerminalReply {
    return terminalReplySchema.parse({
      ok: false,
      error: error instanceof Error ? error.message.slice(0, 300) : 'Terminal could not open.'
    })
  }
}

function commandStaysInsideWorkspace(command: string, session: TerminalSession): boolean {
  // ponytail: this is a guardrail for obvious path escapes, not a shell sandbox; use OS isolation for hostile input.
  if (
    /(?:\$(?:HOME|USERPROFILE|TMPDIR|TEMP)\b|%(?:HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP)%|~[\\/])/i.test(
      command
    )
  )
    return false
  const words = command.match(/"[^"]*"|'[^']*'|[^\s;&|<>]+/gu) ?? []
  return words.every((word) => {
    const value = unquote(word).replace(/^[A-Za-z_][A-Za-z0-9_]*=/u, '')
    if (!isPathOutsideCandidate(value)) return true
    return isInside(session.rootDirectory, resolve(session.workingDirectory, value))
  })
}

function isPathOutsideCandidate(value: string): boolean {
  return (
    value.split(/[\\/]/u).includes('..') ||
    (process.platform !== 'win32' && isAbsolute(value)) ||
    /^[A-Za-z]:[\\/]/u.test(value) ||
    /^\\\\/u.test(value)
  )
}

function isInside(root: string, candidate: string): boolean {
  const path = relative(root, candidate)
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

function unquote(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  )
    return value.slice(1, -1)
  return value
}
