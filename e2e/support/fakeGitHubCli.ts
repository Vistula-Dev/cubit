import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { FakeGitHubState } from './fakeGitHub.ts'

/** Loaded by every Node process the app starts, but only acts in the one called `gh`. */
const isGitHubCli = /^gh(\.exe)?$/i.test(basename(process.argv0))

type Issue = FakeGitHubState['issues'][number]
type PullRequest = FakeGitHubState['pullRequests'][number]

function commitOf({ bare }: FakeGitHubState, branch: string): string | null {
  try {
    return execFileSync('git', ['-C', bare!, 'rev-parse', '--verify', `refs/heads/${branch}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch {
    return null
  }
}

function branches({ bare }: FakeGitHubState): Array<{ name: string }> {
  const args = ['-C', bare!, 'for-each-ref', '--format=%(refname:short)', 'refs/heads']
  return execFileSync('git', args, { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((name) => ({ name }))
}

function editIssue(issue: Issue): Issue {
  const { labels, ...change } = JSON.parse(readFileSync(0, 'utf8')) as Partial<
    Omit<Issue, 'labels'>
  > & { labels?: string[] }
  return Object.assign(issue, change, labels && { labels: labels.map((name) => ({ name })) })
}

function createPullRequest(state: FakeGitHubState): PullRequest {
  const input = JSON.parse(readFileSync(0, 'utf8')) as Record<
    'title' | 'body' | 'head' | 'base',
    string
  > & {
    draft: boolean
  }
  const { id, name, owner } = state.repository
  const number = 42 + state.pullRequests.length
  const created: PullRequest = {
    number,
    title: input.title,
    body: input.body,
    html_url: `https://github.com/${owner.login}/${name}/pull/${number}`,
    state: 'open',
    draft: input.draft,
    node_id: 'PR_node42',
    merged_at: null,
    head: { ref: input.head, sha: commitOf(state, input.head)!, repo: { id } },
    base: { ref: input.base, repo: { id } }
  }
  state.pullRequests.push(created)
  return created
}

function checkUrl({ repository: { name, owner } }: FakeGitHubState, id: number): string {
  return `https://github.com/${owner.login}/${name}/actions/runs/1/job/${id}`
}

/** Answers the GraphQL queries that the tests need. */
function graphqlAnswer(state: FakeGitHubState): Record<string, unknown> {
  const input = JSON.parse(readFileSync(0, 'utf8')) as {
    query?: string
    variables?: { number?: number }
  }
  if (input.query?.includes('statusCheckRollup')) {
    const pr = state.pullRequests.find(({ number }) => number === input.variables?.number)
    return {
      data: {
        repository: {
          pullRequest: pr
            ? {
                isDraft: pr.draft,
                mergeable: pr.mergeable_state === 'dirty' ? 'CONFLICTING' : 'MERGEABLE',
                mergeStateStatus: (pr.mergeable_state ?? 'clean').toUpperCase(),
                reviewDecision: null,
                checksUrl: `${pr.html_url}/checks`,
                baseRef: { refUpdateRule: null, rules: { nodes: [] } },
                latestOpinionatedReviews: { nodes: [] },
                statusCheckRollup: state.checks && {
                  contexts: {
                    nodes: state.checks.map(({ id, name, conclusion, required }) => ({
                      __typename: 'CheckRun',
                      name,
                      status: 'COMPLETED',
                      conclusion: conclusion.toUpperCase(),
                      detailsUrl: checkUrl(state, id),
                      isRequired: required
                    }))
                  }
                }
              }
            : null
        }
      }
    }
  }
  return {
    data: {
      repository: Object.fromEntries(
        state.pullRequests.map(({ number, state: prState, merged_at }) => [
          `pr${number}`,
          { number, state: merged_at ? 'MERGED' : prState.toUpperCase() }
        ])
      )
    }
  }
}

/** The API response, or undefined when GitHub has no such resource. */
function answer(state: FakeGitHubState, method: string, url: URL): unknown {
  const { repository } = state
  if (url.pathname === '/user')
    return { id: 7, login: 'alex', avatar_url: 'https://github.com/alex.png' }
  if (url.pathname === '/search/issues')
    return { total_count: state.issues.length, incomplete_results: false, items: state.issues }
  if (url.pathname === '/graphql') return graphqlAnswer(state)
  const root = [
    `/repos/${repository.owner.login}/${repository.name}`,
    `/repositories/${repository.id}`
  ].find((root) => url.pathname === root || url.pathname.startsWith(`${root}/`))
  if (!root) return undefined
  const path = url.pathname.slice(root.length)
  const [, resource, id] = /^\/(issues|pulls)\/(\d+)$/.exec(path) ?? []
  if (resource === 'issues') {
    const issue = state.issues.find(({ number }) => number === Number(id))
    return issue && method === 'PATCH' ? editIssue(issue) : issue
  }
  if (resource === 'pulls') return state.pullRequests.find(({ number }) => number === Number(id))
  const [, listed] = /^\/branches\/(.+)$/.exec(path) ?? []
  if (listed) return branches(state).find(({ name }) => name === decodeURIComponent(listed))
  const [, ref] = /^\/git\/ref\/heads\/(.+)$/.exec(path) ?? []
  if (ref) {
    const sha = commitOf(state, decodeURIComponent(ref))
    return sha ? { object: { sha } } : undefined
  }
  if (/^\/commits\/[0-9a-f]+\/check-runs$/.test(path))
    return {
      check_runs: (state.checks ?? []).map(({ id, name, conclusion }) => ({
        id,
        name,
        conclusion,
        details_url: checkUrl(state, id),
        html_url: checkUrl(state, id),
        app: { slug: 'github-actions' },
        output: { title: null, summary: null }
      }))
    }
  const [, job] = /^\/actions\/jobs\/(\d+)\/logs$/.exec(path) ?? []
  if (job) return state.checks?.find(({ id }) => id === Number(job))?.log
  switch (path) {
    case '':
      return repository
    case '/labels':
      return [{ name: 'bug' }, { name: 'planning' }]
    case '/assignees':
      return [{ id: 7, login: 'alex' }]
    case '/branches':
      return branches(state)
    case '/pulls':
      return method === 'POST' ? createPullRequest(state) : state.pullRequests
    default:
      return undefined
  }
}

if (isGitHubCli) {
  // Node has already made the first argument a path.
  const command = basename(process.argv[1] ?? '')
  if (command === 'api') {
    const args = process.argv.slice(2)
    const position = args.indexOf('--method')
    const [method, path] = args.slice(position + 1, position + 3)
    const statePath = process.env.CUBIT_FAKE_GITHUB!
    const state = JSON.parse(readFileSync(statePath, 'utf8')) as FakeGitHubState
    const result = answer(state, method, new URL(path, 'https://api.github.com'))
    if (result === undefined) {
      process.stderr.write(`gh: Not Found: ${method} ${path} (HTTP 404)\n`)
      process.exit(1)
    }
    // A query changes nothing, and writing its state back could undo a newer change.
    if (method !== 'GET' && path !== 'graphql') writeFileSync(statePath, JSON.stringify(state))
    writeFileSync(
      1,
      typeof result === 'string'
        ? result
        : JSON.stringify(args.includes('--slurp') ? [result] : result)
    )
  }
  process.exit(0)
}
