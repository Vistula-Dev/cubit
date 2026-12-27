import { spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'

interface TaskResult {
  script: string
  exitCode: number
  durationMs: number
  output: string
}

const SCRIPT_NAME_PATTERN = /^[a-zA-Z0-9:_-]+$/

function spawnPnpmScript(script: string): Promise<TaskResult> {
  if (!SCRIPT_NAME_PATTERN.test(script)) {
    return Promise.resolve({
      script,
      exitCode: 1,
      durationMs: 0,
      output: `Invalid script name: ${script}\n`
    })
  }

  const startedAt = performance.now()
  const npmExecPath = process.env.npm_execpath
  const useNodeExec = Boolean(npmExecPath) && /\.(?:c|m)?js$/i.test(npmExecPath ?? '')
  const command = useNodeExec
    ? process.execPath
    : process.platform === 'win32'
      ? (process.env.ComSpec ?? 'cmd.exe')
      : 'pnpm'
  const args = useNodeExec
    ? [npmExecPath!, 'run', script]
    : process.platform === 'win32'
      ? ['/d', '/s', '/c', `pnpm run ${script}`]
      : ['run', script]

  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })

    const chunks: Buffer[] = []
    child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.stderr?.on('data', (chunk: Buffer) => chunks.push(chunk))

    child.on('error', (error) => {
      resolve({
        script,
        exitCode: 1,
        durationMs: performance.now() - startedAt,
        output: `${Buffer.concat(chunks).toString('utf8')}\n${error.message}\n`
      })
    })

    child.on('close', (code) => {
      resolve({
        script,
        exitCode: code ?? 1,
        durationMs: performance.now() - startedAt,
        output: Buffer.concat(chunks).toString('utf8')
      })
    })
  })
}

async function main(): Promise<void> {
  const scripts = process.argv.slice(2)
  if (scripts.length === 0) {
    console.error('Usage: node scripts/run-parallel.ts <script1> [script2 ...]')
    process.exit(1)
  }

  const startedAt = performance.now()
  const results = await Promise.all(scripts.map((script) => spawnPnpmScript(script)))
  const failed = results.filter((result) => result.exitCode !== 0)

  for (const result of results) {
    const status = result.exitCode === 0 ? 'PASS' : 'FAIL'
    const seconds = (result.durationMs / 1000).toFixed(2)
    console.log(`[${status}] ${result.script} (${seconds}s)`)
    if (result.exitCode !== 0 && result.output.trim().length > 0) {
      process.stderr.write(result.output)
      if (!result.output.endsWith('\n')) process.stderr.write('\n')
    }
  }

  const totalSeconds = ((performance.now() - startedAt) / 1000).toFixed(2)
  if (failed.length > 0) {
    console.error(
      `Parallel run failed (${failed.map((item) => item.script).join(', ')}) in ${totalSeconds}s.`
    )
    process.exit(failed[0].exitCode)
  }

  console.log(`Parallel run completed in ${totalSeconds}s.`)
}

void main()
