import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ContextChip } from '../../../shared/contextChips.ts'
import type {
  GitHubBinding,
  GitHubPullRequest,
  GitHubPullRequestProblem,
  GitHubPullRequestRequest,
  GitHubReply
} from '../../../shared/integrations/github/contracts.ts'
import type { TaskFailure } from '../taskSources/TaskSourceError.ts'
import { redactText } from '../../diagnostics/redact.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import { userMessage } from '../../UserFacingError.ts'
import { repositoryPath, type GitHubClient } from './GitHubClient.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'
import type { ItemRequest, PullRequestLinks } from './PullRequestLinks.ts'
import { keepStart, logExcerpt, plainText } from './problemText.ts'
import { safeHttpUrl } from './safeHttpUrl.ts'

type Check = Extract<GitHubPullRequestProblem, { kind: 'check' }>

/** What a check reported: the job whose log GitHub keeps, or the summary of another service. */
type CheckReport = { jobPath: string } | { summary: string }

const checkRunsSchema = z.object({
  check_runs: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string(),
      conclusion: z.string().nullable(),
      details_url: z.string().nullable(),
      html_url: z.string().nullable(),
      app: z.object({ slug: z.string() }).nullable(),
      output: z.object({ title: z.string().nullable(), summary: z.string().nullable() })
    })
  )
})

const jobSchema = z.object({
  steps: z.array(
    z.object({ conclusion: z.string().nullable(), completed_at: z.string().nullable() })
  )
})

const statusesSchema = z.object({
  statuses: z.array(z.object({ context: z.string(), description: z.string().nullable() }))
})

function logFailure(error: unknown): string {
  const reasons: Partial<Record<TaskFailure['reason'], string>> = {
    missing: 'GitHub no longer has it.',
    denied: 'Your GitHub account may not read it.',
    signedOut: 'GitHub CLI is not signed in.',
    limit: 'GitHub allows no more requests for now.',
    offline: 'GitHub could not be reached.'
  }
  const reason = error instanceof GitHubError ? reasons[error.failure.reason] : undefined
  return `The log could not be read. ${reason ?? userMessage(error, 'GitHub did not say why.')}`
}

/** Collects what an agent needs to repair a pull request, as quoted content. It changes nothing. */
export class PullRequestProblems {
  private readonly client: GitHubClient
  private readonly links: PullRequestLinks
  private readonly projects: ProjectService
  private readonly workspace: GitHubWorkspace

  constructor(
    client: GitHubClient,
    links: PullRequestLinks,
    projects: ProjectService,
    workspace: GitHubWorkspace
  ) {
    this.client = client
    this.links = links
    this.projects = projects
    this.workspace = workspace
  }

  async describe(
    request: Extract<GitHubPullRequestRequest, { action: 'describeProblem' }>
  ): Promise<GitHubReply<'describeProblem'>> {
    const { binding, linked } = await this.links.context(request)
    const pr = linked?.cached
    if (!pr) throw new GitHubError('Refresh the pull request status and retry.')
    const { projectId, workItemId, problem } = request
    const isCheck = problem.kind === 'check'
    const title = `GitHub · #${pr.number}`
    const context: ContextChip = {
      id: randomUUID(),
      kind: 'quote',
      label: (isCheck
        ? `Failed check: ${problem.name}`
        : `Merge conflicts with ${pr.baseBranch}`
      ).slice(0, 200),
      source: {
        title: (isCheck ? `${title} · ${problem.name}` : title).slice(0, 500),
        projectId,
        workItemId,
        url: (isCheck && safeHttpUrl(problem.url)) || pr.url
      },
      parts: [
        {
          text: isCheck
            ? await this.checkText(binding, pr, problem)
            : await this.conflictText(request, binding, pr)
        }
      ]
    }
    return { ok: true, context }
  }

  private async checkText(
    binding: GitHubBinding,
    pr: GitHubPullRequest,
    check: Check
  ): Promise<string> {
    try {
      const report = await this.report(binding, pr.headCommit, check)
      if ('summary' in report) return keepStart(redactText(plainText(report.summary)))
      const [log, failedAt] = await Promise.all([
        this.client.text(`${report.jobPath}/logs`),
        this.failedAt(report.jobPath)
      ])
      return logExcerpt(log, failedAt) || 'The log is empty.'
    } catch (error) {
      return keepStart(redactText(logFailure(error)))
    }
  }

  /** When the step that failed the job ended. Later steps, such as an upload, can fail as well. */
  private async failedAt(jobPath: string): Promise<string | null> {
    // Without the steps, the end of the log is still worth showing.
    const job = await this.client.api(jobPath, jobSchema).catch(() => null)
    return job?.steps.find(({ conclusion }) => conclusion === 'failure')?.completed_at ?? null
  }

  private async report(
    binding: GitHubBinding,
    commit: string,
    { name, url }: Check
  ): Promise<CheckReport> {
    const path = `${repositoryPath(binding)}/commits/${commit}`
    const { check_runs: runs } = await this.client.api(
      `${path}/check-runs?check_name=${encodeURIComponent(name)}&per_page=100`,
      checkRunsSchema
    )
    const named = runs.filter((run) => run.name === name)
    const run =
      named.find(({ details_url, html_url }) =>
        [details_url, html_url].some((link) => url && safeHttpUrl(link) === url)
      ) ??
      named.find(({ conclusion }) => conclusion === 'failure') ??
      named.at(0)
    if (run) {
      // Only GitHub Actions keeps its logs on GitHub. Its check and its job share one ID.
      if (run.app?.slug === 'github-actions')
        return { jobPath: `${repositoryPath(binding)}/actions/jobs/${run.id}` }
      return this.external([run.output.title, run.output.summary])
    }
    const { statuses } = await this.client.api(`${path}/status?per_page=100`, statusesSchema)
    const status = statuses.find(({ context }) => context === name)
    if (!status) throw new GitHubError('The latest commit no longer has this check.')
    return this.external([status.description])
  }

  private external(texts: (string | null)[]): CheckReport {
    const summary = texts.filter(Boolean).join('\n\n')
    return {
      summary: summary || 'Another service ran this check and left no summary on GitHub.'
    }
  }

  private async conflictText(
    request: ItemRequest,
    binding: GitHubBinding,
    { baseBranch, headBranch }: GitHubPullRequest
  ): Promise<string> {
    try {
      const cwd = await this.projects.workspaces.directory(request.workItemId)
      const target = await this.workspace.pushTarget(cwd, binding)
      const base = await this.workspace.fetchBranch(cwd, target, baseBranch)
      const head = await this.workspace.fetchBranch(cwd, target, headBranch)
      const files = await this.workspace.conflictingFiles(cwd, base, head)
      return keepStart(
        [
          `Target branch: ${baseBranch} (commit ${base})`,
          ...(files.length
            ? ['Conflicting files:', ...files.map((file) => `- ${file}`)]
            : ['Git finds no conflicting files between the latest commits on GitHub.'])
        ].join('\n')
      )
    } catch (error) {
      const reason = userMessage(error, 'Git did not say why.')
      return keepStart(
        `Target branch: ${baseBranch}\nThe conflicting files could not be found. ${reason}`
      )
    }
  }
}
