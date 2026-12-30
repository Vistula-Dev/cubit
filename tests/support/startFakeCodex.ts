import { join } from 'node:path'
import { CodexProcess } from '../../src/main/providers/codex/CodexProcess.ts'

type FakeScenario =
  | 'codexContext'
  | 'conversations'
  | 'difficultyEstimate'
  | 'ideaHandoff'
  | 'ideas'
  | 'implementation'
  | 'pullRequestSummaries'
  | 'sandboxPolicy'

interface FakeOptions {
  env?: NodeJS.ProcessEnv
  stopped?: () => void
}

/** Starts the fake Codex app-server that runs one of the scenarios in `fakes`. */
export function startFakeCodex(
  scenario: FakeScenario,
  directory: string,
  { env = process.env, stopped = () => {} }: FakeOptions = {}
): CodexProcess {
  const script = join(process.cwd(), 'tests', 'support', 'fakes', `${scenario}.ts`)
  return new CodexProcess({
    executable: process.execPath,
    args: [script],
    env,
    cwd: directory,
    onExit: stopped
  })
}
