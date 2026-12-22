import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { spawn, type IPty } from 'node-pty'
import {
  terminalRequestSchema,
  type TerminalEvent,
  type TerminalReply,
  type TerminalRequest,
  type TerminalScope
} from '../../shared/terminal.ts'
import { discoverShells, type ShellProfile } from './shells.ts'

interface TerminalSession {
  process: IPty
  attached: boolean
  pending: string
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
  private readonly sessions = new Map<string, TerminalSession>()
  private readonly openDirectory: (scope: TerminalScope) => Promise<string>
  private readonly emit: (event: TerminalEvent) => void
  private readonly spawnTerminal: typeof spawn
  private readonly shells: () => Promise<ShellProfile[]>
  constructor(
    openDirectory: (scope: TerminalScope) => Promise<string>,
    emit: (event: TerminalEvent) => void,
    spawnTerminal: typeof spawn = spawn,
    shells: () => Promise<ShellProfile[]> = discoverShells
  ) {
    this.openDirectory = openDirectory
    this.emit = emit
    this.spawnTerminal = spawnTerminal
    this.shells = shells
  }
  request<Request extends TerminalRequest>(
    input: Request
  ): Promise<TerminalReply<Request['action']>>
  request(input: unknown): Promise<TerminalReply>
  async request(input: unknown): Promise<TerminalReply> {
    const request = terminalRequestSchema.safeParse(input)
    if (!request.success) return { ok: false, error: 'Invalid terminal request.' }
    try {
      return await this.execute(request.data)
    } catch (error) {
      return { ok: false, error: userMessage(error, 'Terminal request failed.') }
    }
  }
  private async execute(request: TerminalRequest): Promise<TerminalReply> {
    switch (request.action) {
      case 'shells':
        return { ok: true, shells: (await this.shells()).map(({ id, name }) => ({ id, name })) }
      case 'githubSignIn':
        return this.start(this.generation, githubSignIn, homedir(), { cols: 100, rows: 24 })
      case 'open': {
        const { generation } = this
        const shell = await this.shell(request.shellId)
        const directory = await this.openDirectory(request.scope)
        return this.start(generation, shell, directory, {
          cols: request.columns,
          rows: request.rows
        })
      }
      case 'attach':
        this.attach(request.sessionId)
        break
      case 'close': {
        const session = this.session(request.sessionId)
        this.sessions.delete(request.sessionId)
        if (!session.exited) session.process.kill()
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
    size: { cols: number; rows: number }
  ): Promise<TerminalReply<'open'>> {
    const workingDirectory = await realpath(directory)
    if (generation !== this.generation) throw new UserFacingError('Terminal startup was cancelled.')
    const sessionId = randomUUID()
    const session: TerminalSession = {
      process: this.spawnTerminal(shell.executable, shell.args, {
        ...size,
        cwd: workingDirectory,
        name: 'xterm-256color',
        env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
      }),
      attached: false,
      pending: '',
      exited: false
    }
    this.sessions.set(sessionId, session)
    session.process.onData((data) => this.receive(sessionId, session, data))
    session.process.onExit(({ exitCode }) => {
      session.exited = true
      this.receive(sessionId, session, `\r\n[terminal exited ${exitCode}]\r\n`)
    })
    return { ok: true, sessionId, workingDirectory, shell: { id: shell.id, name: shell.name } }
  }
  /** Passes output on, or keeps the latest part of it until a window attaches. */
  private receive(sessionId: string, session: TerminalSession, data: string): void {
    if (this.sessions.get(sessionId) !== session) return
    if (session.attached) this.output(sessionId, data, session.exited)
    else session.pending = (session.pending + data).slice(-1_000_000)
  }
  private attach(sessionId: string): void {
    const session = this.session(sessionId)
    if (session.attached) return
    session.attached = true
    this.output(sessionId, session.pending, session.exited)
    session.pending = ''
  }
  closeAll(): void {
    this.generation++
    const sessions = [...this.sessions.values()]
    this.sessions.clear()
    for (const session of sessions) if (!session.exited) session.process.kill()
  }
  private output(sessionId: string, data: string, finished: boolean): void {
    for (let offset = 0; offset < data.length; offset += 1_000_000)
      this.emit({
        sessionId,
        data: data.slice(offset, offset + 1_000_000),
        finished: finished && offset + 1_000_000 >= data.length
      })
    if (!data && finished) this.emit({ sessionId, data, finished })
  }
}
