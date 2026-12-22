import { join } from 'node:path'
import { OwnedProcess } from '../../src/main/providers/OwnedProcess.ts'

type FakeScenario =
  | 'conversations'
  | 'difficultyEstimate'
  | 'ideaHandoff'
  | 'ideas'
  | 'implementation'
  | 'pullRequestSummaries'

interface FakeOptions {
  env?: NodeJS.ProcessEnv
  stopped?: () => void
}

/** Starts the fake Codex app-server that runs one of the scenarios in `fakes`. */
export function startFakeCodex(
  scenario: FakeScenario,
  directory: string,
  { env = process.env, stopped = () => {} }: FakeOptions = {}
): OwnedProcess {
  const script = join(process.cwd(), 'tests', 'support', 'fakes', `${scenario}.ts`)
  return new OwnedProcess({
    executable: process.execPath,
    args: [script],
    env,
    cwd: directory,
    output: 'rpc',
    onExit: stopped
  })
}
