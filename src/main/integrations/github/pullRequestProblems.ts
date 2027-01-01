import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { contextChipMaxBytes, type ContextChip } from '../../../shared/contextChips.ts'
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
import { safeHttpUrl } from './safeHttpUrl.ts'

type Check = Extract<GitHubPullRequestProblem, { kind: 'check' }>

/** What a check reported, with the address of its log if GitHub keeps one. */
interface CheckReport {
  summary: string
  logPath: string | null
}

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

const statusesSchema = z.object({
  statuses: z.array(z.object({ context: z.string(), description: z.string().nullable() }))
})

/** Leaves room in the chip for a comment of the user. */
const maxTextBytes = contextChipMaxBytes - 4096
const maxLogCharacters = 1_000_000
const omittedLog = '[Earlier lines of the log were left out.]\n'

/** The output of the step that failed, which GitHub Actions ends with an error line. */
function failingStep(log: string): string {
  const lines = log
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/, ''))
  const error = lines.findLastIndex((line) => line.startsWith('##[error]'))
  const end = error < 0 ? lines.length : error + 1
  const start = lines.slice(0, end).findLastIndex((line) => line.startsWith('##[group]Run '))
  return lines.slice(Math.max(0, start), end).join('\n')
}

/** Removes colors and other control characters, which an agent cannot read. */
function plainText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g, '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      .trimEnd()
  )
}

function keepEnd(text: string): string {
  const bytes = Buffer.from(text)
  if (bytes.length <= maxTextBytes) return text
  const end = bytes.subarray(bytes.length - maxTextBytes + omittedLog.length).toString()
  // The cut can go through a line, and through a character of it.
  return omittedLog + end.slice(end.indexOf('\n') + 1).replace(/^\uFFFD+/, '')
}

function keepStart(text: string): string {
  const bytes = Buffer.from(text)
  return bytes.length <= maxTextBytes
    ? text
    : `${bytes
        .subarray(0, maxTextBytes - 16)
        .toString()
        .replace(/\uFFFD+$/, '')}…`
}

/** Redacts before shortening, so that a cut cannot leave the end of a secret. */
function logExcerpt(log: string): string {
  return keepEnd(redactText(plainText(failingStep(log)).slice(-maxLogCharacters)))
}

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
      const { summary, logPath } = await this.report(binding, pr.headCommit, check)
      if (!logPath) return keepStart(redactText(plainText(summary)))
      return logExcerpt(await this.client.text(logPath)) || 'The log is empty.'
    } catch (error) {
      return keepStart(redactText(logFailure(error)))
    }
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
        return { summary: '', logPath: `${repositoryPath(binding)}/actions/jobs/${run.id}/logs` }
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
      summary: summary || 'Another service ran this check and left no summary on GitHub.',
      logPath: null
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
