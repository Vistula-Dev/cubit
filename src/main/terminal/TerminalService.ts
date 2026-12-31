import { terminalMarks } from './terminalMarks.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import { answerRequest } from '../answerRequest.ts'
import { BoundedTextBuffer } from '../BoundedTextBuffer.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { spawn, type IDisposable, type IPty } from 'node-pty'
import {
  terminalRequestSchema,
  type TerminalEvent,
  type TerminalReply,
  type TerminalRequest,
  type TerminalSessionInfo,
  type TerminalFilter,
  type TerminalScope
} from '../../shared/terminal.ts'
import { discoverShells, type DiscoverShellsOptions, type ShellProfile } from './shells.ts'

const MAX_PENDING_LENGTH = 1_000_000
const MAX_EVENT_LENGTH = 1_000_000
const DEFAULT_FLUSH_INTERVAL_MS = 16
const DEFAULT_FLUSH_BYTE_LIMIT = 64 * 1024

export interface TerminalTarget {
  windowId?: number
  sendSessions?: (sessions: TerminalSessionInfo[]) => void
  send: (event: TerminalEvent) => void
  isDestroyed?: () => boolean
  onDestroyed?: (listener: () => void) => () => void
}

export interface TerminalServiceOptions {
  flushIntervalMs?: number
  flushByteLimit?: number
}

/** How terminals use a folder, judged by the folder each one started in. */
export interface TerminalFolderUse {
  /** Whether a shell that started inside the folder is still running. */
  open: boolean
  /** When a terminal was last started there since Cubit launched. */
  lastOpenedAt: string | null
}

interface TerminalSession {
  directory: string
  owner?: TerminalTarget
  info?: TerminalSessionInfo
  readMarks: ReturnType<typeof terminalMarks>
  process: IPty
  targets: Map<TerminalTarget, () => void>
  pending: BoundedTextBuffer
  bufferedChunks: string[]
  bufferedBytes: number
  flushTimer?: ReturnType<typeof setTimeout>
  dataDisposable?: IDisposable
  exitDisposable?: IDisposable
  exited: boolean
}

const githubSignIn: ShellProfile = {
  id: 'github',
  name: 'GitHub sign-in',
  executable: 'gh',
  args: ['auth', 'login', '--hostname', 'github.com', '--web']
}

export class TerminalService {
  private generation = 0
  private readonly windowGenerations = new Map<number, number>()

  private readonly sessions = new Map<string, TerminalSession>()
  /** When a terminal last started in each folder, which outlives the session. */
  private readonly openedDirectories = new Map<string, string>()
  private readonly openDirectory: (scope: TerminalScope) => Promise<string>
  private readonly defaultTarget?: TerminalTarget
  private readonly spawnTerminal: typeof spawn
  private readonly shells: (options?: DiscoverShellsOptions) => Promise<ShellProfile[]>
  private readonly flushIntervalMs: number
  private readonly flushByteLimit: number

  constructor(
    openDirectory: (scope: TerminalScope) => Promise<string>,
    emit?: (event: TerminalEvent) => void,
    spawnTerminal: typeof spawn = spawn,
    shells: (options?: DiscoverShellsOptions) => Promise<ShellProfile[]> = discoverShells,
    options: TerminalServiceOptions = {}
  ) {
    this.openDirectory = openDirectory
    this.defaultTarget = emit ? { send: emit } : undefined
    this.spawnTerminal = spawnTerminal
    this.shells = shells
    this.flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS
    this.flushByteLimit = options.flushByteLimit ?? DEFAULT_FLUSH_BYTE_LIMIT
  }

  list(filter: TerminalFilter): TerminalSessionInfo[] {
    const results: TerminalSessionInfo[] = []
    for (const { info, exited } of this.sessions.values()) {
      if (!info || exited) continue
      if (
        'windowId' in filter
          ? info.windowId === filter.windowId
          : 'projectId' in filter
            ? info.projectId === filter.projectId
            : info.workItemId === filter.workItemId
      )
        results.push(info)
    }
    return results
  }

  usageInside(folder: string): TerminalFolderUse {
    const open = [...this.sessions.values()].some(
      ({ directory, exited }) => !exited && isInsideWorkspace(folder, directory)
    )
    let lastOpenedAt: string | null = null
    for (const [directory, openedAt] of this.openedDirectories)
      if ((!lastOpenedAt || openedAt > lastOpenedAt) && isInsideWorkspace(folder, directory))
        lastOpenedAt = openedAt
    return { open, lastOpenedAt }
  }

  private publish(session: TerminalSession): void {
    if (session.info) session.owner?.sendSessions?.(this.list({ windowId: session.info.windowId }))
  }

  closeWindow(windowId: number): void {
    this.windowGenerations.set(windowId, (this.windowGenerations.get(windowId) ?? 0) + 1)
    for (const [id, session] of this.sessions) {
      if (session.owner?.windowId !== windowId) continue
      this.sessions.delete(id)
      this.disposeSession(session)
    }
  }

  request<Request extends TerminalRequest>(
    input: Request,
    target?: TerminalTarget
  ): Promise<TerminalReply<Request['action']>>
  request(input: unknown, target?: TerminalTarget): Promise<TerminalReply>
  async request(input: unknown, target?: TerminalTarget): Promise<TerminalReply> {
    return answerRequest(
      terminalRequestSchema,
      input,
      { invalid: 'Invalid terminal request.', failed: 'Terminal request failed.' },
      (request) => this.execute(request, target)
    )
  }

  private async execute(request: TerminalRequest, target?: TerminalTarget): Promise<TerminalReply> {
    const owner = target ?? this.defaultTarget
    const windowId = owner?.windowId ?? 0
    const windowGeneration = this.windowGenerations.get(windowId)
    switch (request.action) {
      case 'list':
        return { ok: true, sessions: this.list(request.filter ?? { windowId }) }
      case 'shells':
        return {
          ok: true,
          shells: (await this.shells({ refresh: true })).map(({ id, name }) => ({ id, name }))
        }
      case 'githubSignIn':
        return this.start(
          this.generation,
          githubSignIn,
          homedir(),
          { cols: 100, rows: 24 },
          owner,
          windowGeneration
        )
      case 'open': {
        const { generation } = this
        const shell = await this.shell(request.shellId)
        const directory = await this.openDirectory(request.scope)
        return this.start(
          generation,
          shell,
          directory,
          {
            cols: request.columns,
            rows: request.rows
          },
          owner,
          windowGeneration,
          request.scope
        )
      }
      case 'attach':
        this.attach(request.sessionId, target ?? this.defaultTarget)
        break
      case 'close': {
        const session = this.session(request.sessionId)
        this.sessions.delete(request.sessionId)
        this.disposeSession(session)
        this.publish(session)
        break
      }
      case 'clear':
        this.runningProcess(request.sessionId).clear()
        break
      case 'input':
        this.runningProcess(request.sessionId).write(request.data)
        break
      case 'resize':
        this.runningProcess(request.sessionId).resize(request.columns, request.rows)
    }
    return { ok: true }
  }

  private async shell(id: string | undefined): Promise<ShellProfile> {
    const profiles = await this.shells()
    const shell = id ? profiles.find((profile) => profile.id === id) : profiles[0]
    if (!shell) throw new UserFacingError('The selected shell is unavailable.')
    return shell
  }

  private session(id: string): TerminalSession {
    const session = this.sessions.get(id)
    if (!session) throw new UserFacingError('Terminal is closed.')
    return session
  }

  private runningProcess(id: string): IPty {
    const session = this.session(id)
    if (session.exited) throw new UserFacingError('Terminal process has exited.')
    return session.process
  }

  /** Starts a shell unless every terminal was closed since the generation was read. */
  private async start(
    generation: number,
    shell: ShellProfile,
    directory: string,
    size: { cols: number; rows: number },
    owner: TerminalTarget | undefined,
    windowGeneration: number | undefined,
    scope?: TerminalScope
  ): Promise<TerminalReply<'open'>> {
    const workingDirectory = await realpath(directory)
    const windowId = owner?.windowId ?? 0
    if (
      generation !== this.generation ||
      windowGeneration !== this.windowGenerations.get(windowId) ||
      owner?.isDestroyed?.()
    )
      throw new UserFacingError('Terminal startup was cancelled.')
    const sessionId = randomUUID()
    const opened = { sessionId, workingDirectory, shell: { id: shell.id, name: shell.name } }
    const session: TerminalSession = {
      directory: workingDirectory,
      owner,
      readMarks: terminalMarks(),
      info: scope ? { ...scope, ...opened, windowId, state: 'unknown', title: '' } : undefined,
      process: this.spawnTerminal(shell.executable, shell.args, {
        ...size,
        cwd: workingDirectory,
        name: 'xterm-256color',
        env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
      }),
      targets: new Map(),
      pending: new BoundedTextBuffer(MAX_PENDING_LENGTH),
      bufferedChunks: [],
      bufferedBytes: 0,
      exited: false
    }
    this.sessions.set(sessionId, session)
    this.openedDirectories.set(workingDirectory, new Date().toISOString())
    session.dataDisposable = session.process.onData((data) =>
      this.receive(sessionId, session, data)
    )
    session.exitDisposable = session.process.onExit(({ exitCode }) => {
      session.exited = true
      this.publish(session)
      this.receive(sessionId, session, `\r\n[terminal exited ${exitCode}]\r\n`)
    })
    this.publish(session)
    return { ok: true, ...opened }
  }

  /** Coalesces output for attached windows, or buffers the tail until a window attaches. */
  private receive(sessionId: string, session: TerminalSession, data: string): void {
    if (this.sessions.get(sessionId) !== session) return
    const info = session.info
    if (info && !session.exited) {
      const next = session.readMarks(data, info)
      if (next.state !== info.state || next.command !== info.command || next.title !== info.title) {
        session.info = { ...info, ...next }
        this.publish(session)
      }
    }
    if (session.targets.size === 0) {
      session.pending.append(data)
      return
    }
    session.bufferedChunks.push(data)
    session.bufferedBytes += Buffer.byteLength(data)
    if (session.exited || session.bufferedBytes >= this.flushByteLimit) {
      this.flush(sessionId, session)
      return
    }
    if (!session.flushTimer) {
      session.flushTimer = setTimeout(() => {
        session.flushTimer = undefined
        this.flush(sessionId, session)
      }, this.flushIntervalMs)
    }
  }

  private flush(sessionId: string, session: TerminalSession): void {
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = undefined
    }
    if (this.sessions.get(sessionId) !== session) return
    if (session.bufferedChunks.length === 0) return
    const data =
      session.bufferedChunks.length === 1
        ? session.bufferedChunks[0]
        : session.bufferedChunks.join('')
    session.bufferedChunks.length = 0
    session.bufferedBytes = 0
    this.output(session.targets.keys(), sessionId, data, session.exited)
  }

  private attach(sessionId: string, target?: TerminalTarget): void {
    const session = this.session(sessionId)
    if (!target || target.isDestroyed?.() || session.targets.has(target)) return
    if (session.targets.size > 0 && session.bufferedChunks.length > 0)
      this.flush(sessionId, session)
    const wasEmpty = session.targets.size === 0
    session.targets.set(target, () => undefined)
    const unsubscribe = target.onDestroyed?.(() => this.detach(session, target))
    if (unsubscribe && session.targets.has(target)) session.targets.set(target, unsubscribe)
    if (!session.targets.has(target)) return
    if (wasEmpty && (!session.pending.isEmpty || session.exited)) {
      const pending = session.pending.toString()
      session.pending.clear()
      this.output([target], sessionId, pending, session.exited)
    }
  }

  private detach(session: TerminalSession, target: TerminalTarget): void {
    const unsubscribe = session.targets.get(target)
    if (!unsubscribe) return
    session.targets.delete(target)
    unsubscribe()
    if (session.targets.size === 0) {
      if (session.flushTimer) {
        clearTimeout(session.flushTimer)
        session.flushTimer = undefined
      }
      if (session.bufferedChunks.length > 0) {
        for (const chunk of session.bufferedChunks) session.pending.append(chunk)
        session.bufferedChunks.length = 0
        session.bufferedBytes = 0
      }
    }
  }

  closeAll(): void {
    this.generation++
    const sessions = [...this.sessions.values()]
    this.sessions.clear()
    for (const session of sessions) this.disposeSession(session)
  }

  private disposeSession(session: TerminalSession): void {
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = undefined
    }
    session.bufferedChunks.length = 0
    session.bufferedBytes = 0
    session.pending.clear()
    for (const unsubscribe of session.targets.values()) unsubscribe()
    session.targets.clear()
    session.dataDisposable?.dispose()
    session.exitDisposable?.dispose()
    if (!session.exited) session.process.kill()
  }

  private output(
    targets: Iterable<TerminalTarget>,
    sessionId: string,
    data: string,
    finished: boolean
  ): void {
    const recipients = [...targets]
    if (recipients.length === 0) return
    if (data.length === 0) {
      if (finished) {
        const event: TerminalEvent = { sessionId, data: '', finished: true }
        for (const target of recipients) target.send(event)
      }
      return
    }
    for (let offset = 0; offset < data.length; offset += MAX_EVENT_LENGTH) {
      const event: TerminalEvent = {
        sessionId,
        data: data.slice(offset, offset + MAX_EVENT_LENGTH),
        finished: finished && offset + MAX_EVENT_LENGTH >= data.length
      }
      for (const target of recipients) target.send(event)
    }
  }
}
