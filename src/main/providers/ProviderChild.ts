import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { UserFacingError, reportUnexpectedError } from '../UserFacingError.ts'
import { PendingRequests } from './PendingRequests.ts'
import { spawnProviderProcess, terminateProcessTree } from './processTree.ts'

export interface ProviderChildOptions {
  /** Names the provider in error messages. */
  name: string
  executable: string
  args: string[]
  env: NodeJS.ProcessEnv
  cwd: string
  /** Fields that the protocol adds to every request. */
  envelope?: object
  maxLineLength?: number
  /** Receives every line of output that is not empty. Throwing stops the process. */
  onLine?: (line: string) => void
  onExit?: () => void
}

/** One provider child process: its lines of output, its pending requests and its termination. */
export class ProviderChild {
  readonly pending: PendingRequests
  private readonly options: ProviderChildOptions
  private readonly child: ChildProcessWithoutNullStreams
  private readonly closed: Promise<void>
  private readonly decoder = new StringDecoder('utf8')
  private buffer = ''
  private stopping: Promise<void> | undefined
  private ended = false
  private exitCode: number | null | undefined

  constructor(options: ProviderChildOptions) {
    const { name, executable, args, env, cwd, envelope } = options
    this.options = options
    this.pending = new PendingRequests(name, (id, method, params) =>
      this.write({ ...envelope, id, method, params })
    )
    this.child = spawnProviderProcess(executable, args, env, cwd)
    this.closed = new Promise((resolve) => {
      this.child.once('close', (code) => {
        this.ended = true
        this.exitCode = code
        this.pending.rejectAll(`${name} process exited. Refresh to reconnect.`)
        options.onExit?.()
        resolve()
      })
    })
    this.child.on('error', () => this.pending.rejectAll(`Could not launch the ${name} executable.`))
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr])
      stream.on('error', () => this.fail(`${name} communication stream closed.`))
    this.child.stderr.resume()
    this.child.stdout.on('data', (chunk: Buffer) => this.read(chunk))
  }

  get running(): boolean {
    return !this.ended && this.child.pid !== undefined
  }

  /** Waits until the process exits by itself. */
  async wait(): Promise<void> {
    await this.closed
    if (this.exitCode !== 0) throw new UserFacingError(`${this.options.name} command failed.`)
  }

  write(value: unknown): void {
    if (!this.running || this.stopping)
      throw new UserFacingError(`${this.options.name} is stopped.`)
    this.child.stdin.write(JSON.stringify(value) + '\n')
  }

  /** Writes a message that no longer matters once the process has stopped, such as an answer. */
  writeIfRunning(value: unknown): void {
    if (this.running && !this.stopping) this.write(value)
  }

  endInput(): void {
    if (this.running && !this.stopping) this.child.stdin.end()
  }

  stop(): Promise<void> {
    this.stopping ??= this.terminate()
    return this.stopping
  }

  private read(chunk: Buffer): void {
    const { name, onLine, maxLineLength = 4 * 1024 * 1024 } = this.options
    if (!onLine) return
    try {
      this.buffer += this.decoder.write(chunk)
      if (this.buffer.length > maxLineLength) throw new Error('Oversized line.')
      let index: number
      while ((index = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, index).trim()
        this.buffer = this.buffer.slice(index + 1)
        if (line) onLine(line)
      }
    } catch (error) {
      // A syntax error quotes the output, which must not reach the log.
      if (!(error instanceof SyntaxError)) reportUnexpectedError(error)
      this.fail(`${name} sent invalid or oversized data.`)
    }
  }

  private fail(message: string): void {
    this.pending.rejectAll(message)
    void this.stop()
  }

  private async terminate(): Promise<void> {
    this.pending.rejectAll('Provider operation cancelled.')
    await terminateProcessTree(this.child, () => this.ended, this.closed)
  }
}
