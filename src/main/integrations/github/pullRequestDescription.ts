import type { ConversationModelTarget } from '../../../shared/modelTargets.ts'
import { z } from 'zod'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { WorkItemTimelineEntry } from '../../../shared/workItems/workItemTimeline.ts'
import { taskPRReference } from '../../../shared/integrations/taskSources/externalTask.ts'
import { publicationDescription } from '../taskSources/publicationDescription.ts'
import { GitHubError } from './GitHubError.ts'

export const pullRequestSummariesSchema = z
  .object({
    implementation: z.string().trim().min(1).max(2000),
    review: z.string().trim().min(1).max(2000)
  })
  .strict()
export type PullRequestSummaries = z.infer<typeof pullRequestSummariesSchema>

export interface PullRequestSummaryInput {
  projectId: string
  target: ConversationModelTarget | null
  workItemName: string
  workItemDescription: string
  implementation: string
  review: string
}

function nestSummaryHeadings(summary: string): string {
  const lines = summary.split('\n')
  const headings: Array<{ index: number; level: number; text: string }> = []
  let fence: string | undefined
  for (const [index, line] of lines.entries()) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (delimiter) {
      if (!fence) fence = delimiter
      else if (delimiter[0] === fence[0] && delimiter.length >= fence.length) fence = undefined
      continue
    }
    if (fence) continue
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|\s*)$/.exec(line)
    if (heading) headings.push({ index, level: heading[1].length, text: heading[2] ?? '' })
    else if (index > 0 && lines[index - 1].trim() && /^ {0,3}(?:=+|-+)\s*$/.test(line)) {
      headings.push({
        index: index - 1,
        level: line.trim()[0] === '=' ? 1 : 2,
        text: lines[index - 1].trim()
      })
      lines[index] = ''
    }
  }
  const firstLevel = Math.min(...headings.map(({ level }) => level))
  for (const { index, level, text } of headings)
    lines[index] = `${'#'.repeat(Math.min(6, level - firstLevel + 3))} ${text}`
  return lines.join('\n')
}

function verificationFailures(timeline: readonly WorkItemTimelineEntry[], runId?: string): string {
  const start = timeline.findLastIndex(
    (entry) => entry.type === 'checks_started' && entry.agentRunId === runId
  )
  const results = new Map<
    string,
    Extract<WorkItemTimelineEntry, { type: 'check_successful' | 'check_failed' }>['payload']
  >()
  for (const entry of timeline.slice(start + 1))
    if (
      (entry.type === 'check_successful' || entry.type === 'check_failed') &&
      entry.agentRunId === runId
    )
      results.set(entry.payload.checkId, entry.payload)
  return (
    [...results.values()]
      .filter(({ outcome }) => outcome !== 'pass')
      .map(
        ({ name, outcome, exitCode }) =>
          `- ${name.replace(/[\\`*_[\]<>]/g, '\\$&')}: ${outcome}${exitCode === null ? '' : ` (exit code ${exitCode})`}.`
      )
      .join('\n') || 'No failed automated checks.'
  )
}

export async function buildPullRequestDescription(
  item: Pick<WorkItemData, 'description' | 'externalTask' | 'timeline'>,
  summaries: PullRequestSummaries,
  runId?: string
): Promise<string> {
  const body = taskPRReference(
    item.externalTask,
    `## Work Item\n\n${await publicationDescription(item.description)}\n\n## Implementation\n\n${nestSummaryHeadings(summaries.implementation)}\n\n## Review\n\n${nestSummaryHeadings(summaries.review)}\n\n## Verification\n\n${verificationFailures(item.timeline, runId)}`
  )
  if (body.length > 65000)
    throw new GitHubError(
      'The PR description exceeds GitHub’s limit. Shorten the Work Item description; it will not be truncated.'
    )
  return body
}
