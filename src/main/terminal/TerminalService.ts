import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { spawn, type IPty } from 'node-pty'
import {
  terminalRequestSchema,
  type TerminalEvent,
  type TerminalReply,
  type TerminalScope
} from '../../shared/terminal.ts'
import { discoverShells, type ShellProfile } from './shells.ts'

interface TerminalSession {
  process: IPty
  attached: boolean
  pending: string
  exited: boolean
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
  async request(input: unknown): Promise<TerminalReply> {
    const parsed = terminalRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid terminal request.' }
    const request = parsed.data
    try {
      if (request.action === 'shells')
        return { ok: true, shells: (await this.shells()).map(({ id, name }) => ({ id, name })) }
      if (request.action === 'open' || request.action === 'githubSignIn') {
        const generation = this.generation
        const profiles = request.action === 'open' ? await this.shells() : []
        const shell =
          request.action === 'githubSignIn'
            ? {
                id: 'github',
                name: 'GitHub sign-in',
                executable: 'gh',
                args: ['auth', 'login', '--hostname', 'github.com', '--web']
              }
            : request.shellId
              ? profiles.find(({ id }) => id === request.shellId)
              : profiles[0]
        if (!shell) throw new UserFacingError('The selected shell is unavailable.')
        const workingDirectory = await realpath(
          request.action === 'githubSignIn' ? homedir() : await this.openDirectory(request.scope)
        )
        if (generation !== this.generation)
          throw new UserFacingError('Terminal startup was cancelled.')
        const sessionId = randomUUID()
        const child = this.spawnTerminal(shell.executable, shell.args, {
          cwd: workingDirectory,
          cols: request.action === 'open' ? request.columns : 100,
          rows: request.action === 'open' ? request.rows : 24,
          name: 'xterm-256color',
          env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
        })
        const session: TerminalSession = {
          process: child,
          attached: false,
          pending: '',
          exited: false
        }
        this.sessions.set(sessionId, session)
        child.onData((data) => {
          if (this.sessions.get(sessionId) !== session) return
          if (!session.attached) session.pending = (session.pending + data).slice(-1_000_000)
          else this.output(sessionId, data, false)
        })
        child.onExit(({ exitCode }) => {
          if (this.sessions.get(sessionId) !== session) return
          session.exited = true
          const data = `\r\n[terminal exited ${exitCode}]\r\n`
          if (session.attached) this.output(sessionId, data, true)
          else session.pending = (session.pending + data).slice(-1_000_000)
        })
        return { ok: true, sessionId, workingDirectory, shell: { id: shell.id, name: shell.name } }
      }
      const session = this.sessions.get(request.sessionId)
      if (!session) throw new UserFacingError('Terminal is closed.')
      if (request.action === 'close') {
        this.sessions.delete(request.sessionId)
        if (!session.exited) session.process.kill()
      } else if (request.action === 'attach') {
        if (!session.attached) {
          session.attached = true
          this.output(request.sessionId, session.pending, session.exited)
          session.pending = ''
        }
      } else {
        if (session.exited) throw new UserFacingError('Terminal process has exited.')
        if (request.action === 'clear') session.process.clear()
        else if (request.action === 'input') session.process.write(request.data)
        else session.process.resize(request.columns, request.rows)
      }
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(error, 'Terminal request failed.')
      }
    }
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
