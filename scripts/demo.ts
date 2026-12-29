import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(import.meta.dirname, '..')

/** The names that `pnpm demo` accepts. Each file in `e2e/demos` is one demo. */
export function listDemos(): string[] {
  const folder = join(root, 'e2e/demos')
  // Git does not keep the folder once its last demo is deleted.
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((file) => file.endsWith('.ts'))
    .map((file) => file.slice(0, -'.ts'.length))
}

function run(script: string, args: string[], env?: NodeJS.ProcessEnv): boolean {
  const { status } = spawnSync(process.execPath, [join(root, script), ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: 'inherit'
  })
  return status === 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const name = process.argv[2]
  const demos = listDemos()
  if (!demos.includes(name)) {
    console.error(name ? `Unknown demo: ${name}` : 'Usage: pnpm demo <name>')
    console.error(`Available demos: ${demos.join(', ') || 'none'}`)
    process.exitCode = 1
  } else if (
    // The app runs from `out`, so an earlier build would show an earlier interface.
    !run('scripts/perf/build.ts', []) ||
    !run('node_modules/@playwright/test/cli.js', ['test', '-c', 'e2e/demo.config.ts'], {
      CUBIT_DEMO: name
    })
  )
    process.exitCode = 1
}
