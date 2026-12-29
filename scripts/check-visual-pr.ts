import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { gitRaw, parseNullSeparatedPaths } from './hook-utils.ts'

const OPT_OUT_LABEL = 'no-visual-change'
const IMAGE = /!\[[^\]]*\]\([^)\s]+|<img\s[^>]*src=/i
const TEST_STEPS = /^#{1,6}[ \t]+How to test\b[^\n]*\n\s*(?!\s|#{1,6}\s)\S/im

interface PullRequest {
  body: string | null
  labels: { name: string }[]
  base: { sha: string }
  head: { sha: string }
}

/** Lists what the description of a pull request with visible changes is missing. */
export function findMissingParts(
  { body, labels }: Pick<PullRequest, 'body' | 'labels'>,
  changedFiles: string[]
): string[] {
  if (!changedFiles.some((file) => file.startsWith('src/renderer/'))) return []
  if (labels.some(({ name }) => name === OPT_OUT_LABEL)) return []
  // Comments are invisible to the reader.
  const visibleBody = (body ?? '').replaceAll(/<!--[\s\S]*?-->/g, '')
  const missing: string[] = []
  if (!IMAGE.test(visibleBody)) missing.push('a screenshot (publish it with pnpm pr:screenshots)')
  if (!TEST_STEPS.test(visibleBody)) missing.push('a "How to test" heading with steps under it')
  return missing
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8')) as {
    pull_request: PullRequest
  }
  const { base, head } = event.pull_request
  const diff = gitRaw(process.cwd(), ['diff', '--name-only', '-z', `${base.sha}...${head.sha}`])
  if (diff === null) throw new Error('Could not list the changed files.')
  const missing = findMissingParts(event.pull_request, parseNullSeparatedPaths(diff))
  for (const part of missing)
    console.log(`::error::This pull request changes src/renderer, so it needs ${part}.`)
  if (missing.length > 0) {
    console.log(
      `Edit the description, or add the ${OPT_OUT_LABEL} label if nothing looks different.`
    )
    process.exitCode = 1
  }
}
