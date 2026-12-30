import { mapConcurrently } from '../../mapConcurrently.ts'
import { z } from 'zod'
import type { ExternalTask } from '../../../shared/integrations/taskSources/externalTask.ts'
import type { StageSuggestion } from '../../../shared/integrations/taskSources/stageSuggestion.ts'
import type { GitHubBinding } from '../../../shared/integrations/github/contracts.ts'
import { remotePullRequestSchema, type GitHubClient } from '../github/GitHubClient.ts'

type Task = Pick<ExternalTask, 'vendor' | 'id' | 'url' | 'status'>
type Repository = Pick<GitHubBinding, 'owner' | 'repository' | 'repositoryId' | 'baseBranch'>
type Reader = Pick<GitHubClient, 'branches' | 'api'>
export type StageLookup = (projectId: string, task: Task) => Promise<StageSuggestion>

const pullSchema = remotePullRequestSchema.pick({
  number: true,
  title: true,
  body: true,
  html_url: true,
  state: true,
  merged_at: true
})

function references(task: Task, repositoryId: number): (text: string) => boolean {
  const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const link = new RegExp(`(?:^|[^a-z0-9])${escape(task.url)}(?![a-z0-9_-])`, 'i')
  const [repo, number] = task.id.split('_')
  const reference =
    task.vendor === 'clickup'
      ? new RegExp(`\\bCU-${escape(task.id)}(?![a-z0-9_])`, 'i')
      : Number(repo) === repositoryId
        ? new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\\s+#${number}\\b`, 'i')
        : null
  return (text) => link.test(text) || !!reference?.test(text)
}

async function findPulls(
  task: Task,
  repo: Repository,
  client: Reader,
  result: StageSuggestion
): Promise<void> {
  const matches = references(task, repo.repositoryId)
  try {
    for (let page = 1; ; page++) {
      const pulls = await client.api(
        `/repos/${repo.owner}/${repo.repository}/pulls?state=all&per_page=100&page=${page}`,
        z.array(pullSchema)
      )
      for (const pr of pulls) {
        if (matches(pr.title) || matches(pr.body ?? ''))
          result.pullRequests.push({
            number: pr.number,
            title: pr.title,
            url: pr.html_url,
            state: pr.merged_at ? 'merged' : pr.state
          })
      }
      if (pulls.length < 100) return
    }
  } catch {
    result.unchecked.push('Could not check all GitHub pull requests.')
  }
}

async function findBranches(
  task: Task,
  { owner, repository, baseBranch }: Repository,
  client: Reader,
  result: StageSuggestion
): Promise<void> {
  const id = task.vendor === 'github' ? task.id.split('_')[1] : task.id
  const branchId = new RegExp(`(?:^|[^a-z0-9])${id}(?![a-z0-9])`, 'i')
  try {
    const names = (await client.branches(owner, repository)).filter(
      (name) => name !== baseBranch && branchId.test(name)
    )
    await mapConcurrently(names, 4, async (name) => {
      try {
        const path = `/repos/${owner}/${repository}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(name)}?per_page=1`
        const { ahead_by } = await client.api(
          path,
          z.object({ ahead_by: z.number().int().nonnegative() })
        )
        if (ahead_by)
          result.branches.push({
            name,
            commits: ahead_by,
            url: `https://github.com/${owner}/${repository}/tree/${name.split('/').map(encodeURIComponent).join('/')}`
          })
      } catch {
        result.unchecked.push(`Could not compare ${name} with ${baseBranch}.`)
      }
    })
  } catch {
    result.unchecked.push('Could not check pushed branches.')
  }
}

export async function suggestStage(
  task: Task,
  connect: () => Promise<Repository>,
  client: Reader
): Promise<StageSuggestion> {
  const result: StageSuggestion = {
    stage: null,
    reason: '',
    status: task.status,
    url: task.url,
    pullRequests: [],
    branches: [],
    unchecked: []
  }
  let repo: Repository
  try {
    repo = await connect()
  } catch {
    result.unchecked.push(
      'Could not check GitHub. Connect this Project to GitHub or verify its connection.'
    )
    return result
  }
  await Promise.all([
    findPulls(task, repo, client, result),
    findBranches(task, repo, client, result)
  ])
  const open = result.pullRequests.find((p) => p.state === 'open')
  const merged = result.pullRequests.find((p) => p.state === 'merged')
  const [branch] = result.branches
  if (open)
    return { ...result, stage: 'Review', reason: `#${open.number} is open and mentions this task.` }
  if (branch)
    return {
      ...result,
      stage: 'In progress',
      reason: `${branch.name} is ${branch.commits} commit${branch.commits === 1 ? '' : 's'} ahead of ${repo.baseBranch}.`
    }
  if (result.unchecked.length) return result
  if (merged) return { ...result, stage: 'Done', reason: `#${merged.number} was merged.` }
  return {
    ...result,
    stage: 'Backlog',
    reason: 'no open or merged pull request or branch ahead of the target matched this task.'
  }
}
