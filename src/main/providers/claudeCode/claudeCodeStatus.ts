import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import { UserFacingError } from '../../UserFacingError.ts'
import type { ProviderInspection } from '../HostedProvider.ts'
import { claudeAuthStatusSchema } from './claudeCodeProtocol.ts'

const executeFile = promisify(execFile)

/** Asks the Claude Code CLI for its version, sign-in state and plan. */
export async function readClaudeCodeStatus(
  executable: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal
): Promise<Omit<ProviderInspection, 'models'>> {
  const run = async (args: string[]): Promise<string> =>
    (
      await executeFile(executable, args, {
        env,
        cwd: homedir(),
        signal,
        timeout: 15000,
        windowsHide: true,
        maxBuffer: 1024 * 1024
      })
    ).stdout
  try {
    const [version, authStatus] = await Promise.all([
      run(['--version']),
      run(['auth', 'status', '--json'])
    ])
    const { loggedIn, planTier, subscriptionType } = claudeAuthStatusSchema.parse(
      JSON.parse(authStatus)
    )
    return {
      version: version.trim().split(/\s/)[0]?.slice(0, 200) || null,
      authenticated: loggedIn,
      plan: planTier ?? subscriptionType
    }
  } catch (error) {
    signal.throwIfAborted()
    throw new UserFacingError(
      'Claude Code did not respond. Check the selected claude executable.',
      {
        cause: error
      }
    )
  }
}
