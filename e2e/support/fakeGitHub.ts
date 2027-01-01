import { copyFile, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ElectronApplication } from '@playwright/test'
import { userData } from './app'

/** What GitHub knows. The fake CLI reads and changes it in a file, because each call is a process. */
export interface FakeGitHubState {
  repository: {
    id: number
    name: string
    owner: { login: string }
    default_branch: string
    permissions: { push: boolean }
  }
  /** The bare repository that holds the branches. */
  bare?: string
  issues: Array<{
    number: number
    title: string
    body: string
    state: string
    html_url: string
    labels: Array<{ name: string }>
    assignees: Array<{ id: number; login: string }>
  }>
  pullRequests: Array<{
    node_id: string
    number: number
    title: string
    body: string
    html_url: string
    state: 'open' | 'closed'
    draft: boolean
    merged_at: string | null
    mergeable_state?: string
    head: { ref: string; sha: string; repo: { id: number } }
    base: { ref: string; repo: { id: number } }
  }>
  /** The checks that GitHub Actions ran for every pull request. */
  checks?: Array<{
    id: number
    name: string
    conclusion: 'success' | 'failure'
    required: boolean
    log: string
  }>
}

const statePath = (): string => join(userData, 'fake-github.json')

export async function changeFakeGitHub(change: (state: FakeGitHubState) => void): Promise<void> {
  const state = JSON.parse(await readFile(statePath(), 'utf8')) as FakeGitHubState
  change(state)
  await writeFile(statePath(), JSON.stringify(state))
}

/** Puts a fake `gh` first on the PATH of the running app. */
export async function installFakeGitHub(
  app: ElectronApplication,
  state: FakeGitHubState
): Promise<void> {
  await writeFile(statePath(), JSON.stringify(state))
  const directory = join(userData, 'fake-github')
  await mkdir(directory, { recursive: true })
  // Windows starts only real executables by name, so the fake is Node itself called `gh`.
  if (process.platform === 'win32') await copyFile(process.execPath, join(directory, 'gh.exe'))
  else {
    // A test installs the fake again after a restart, and a link cannot be created twice.
    await rm(join(directory, 'gh'), { force: true })
    await symlink(process.execPath, join(directory, 'gh'))
  }
  const script = pathToFileURL(join(process.cwd(), 'e2e', 'support', 'fakeGitHubCli.ts')).href
  await app.evaluate(
    (_electron, { path, options, statePath }) => {
      process.env.PATH = `${path}${process.env.PATH ?? ''}`
      process.env.NODE_OPTIONS = options
      process.env.CUBIT_FAKE_GITHUB = statePath
    },
    { path: `${directory}${delimiter}`, options: `--import=${script}`, statePath: statePath() }
  )
}
