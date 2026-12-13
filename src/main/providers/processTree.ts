import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'

/** Spawns a provider child process detached on POSIX so its whole process group can be cleaned up. */
export function spawnProviderProcess(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd: string
): ChildProcessWithoutNullStreams {
  const child = spawn(executable, args, {
    env,
    cwd,
    shell: false,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: 'pipe'
  })
  child.once('exit', () => {
    if (process.platform !== 'win32' && child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        /* No remaining process group. */
      }
    }
  })
  return child
}

/** Terminates a spawned provider process and its entire child process tree. */
export async function terminateProcessTree(
  child: ChildProcessWithoutNullStreams,
  ended: () => boolean,
  closed: Promise<void>
): Promise<void> {
  const pid = child.pid
  if (!pid || ended()) return closed
  if (process.platform === 'win32') {
    await new Promise<void>((resolve) => {
      const killer = spawn(
        join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/PID', String(pid), '/T', '/F'],
        { windowsHide: true, shell: false, stdio: 'ignore', timeout: 3000 }
      )
      killer.once('error', () => {
        child.kill()
        resolve()
      })
      killer.once('close', (code) => {
        if (code !== 0) child.kill()
        resolve()
      })
    })
  } else {
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      /* Already exited. */
    }
  }
  const force = setTimeout(() => {
    try {
      if (process.platform === 'win32') child.kill('SIGKILL')
      else process.kill(-pid, 'SIGKILL')
    } catch {
      /* Already exited. */
    }
  }, 1500)
  try {
    await closed
  } finally {
    clearTimeout(force)
  }
}
