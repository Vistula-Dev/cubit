import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { listDemos } from './demo.ts'
import { gitRaw, parseNullSeparatedPaths } from './hook-utils.ts'

const OPT_OUT_LABEL = 'no-visual-change'
const IMAGE = /!\[([^\]]*)\]\([^)\s]+|<img\s[^>]*>/gi
const DEMO_COMMAND = /\bpnpm (?:run )?demo[ \t]+(\w[\w-]*)/g
const TEST_STEPS = /^#{1,6}[ \t]+How to test\b[^\n]*\n\s*(?!\s|#{1,6}\s)\S/im

interface PullRequest {
  body: string | null
  labels: { name: string }[]
  base: { sha: string }
  head: { sha: string }
}

/** Comments are invisible to the reader. */
function visibleText(body: string | null): string {
  return (body ?? '').replaceAll(/<!--[\s\S]*?-->/g, '')
}

/** Lists the scenarios that a description tells the reader to open but that do not exist. */
export function findUnknownDemos(body: string | null, demos: string[]): string[] {
  const names = [...visibleText(body).matchAll(DEMO_COMMAND)].map(([, name]) => name)
  return [...new Set(names)].filter((name) => !demos.includes(name))
}

/** Lists what the description of a pull request with visible changes is missing. */
export function findMissingParts(
  { body, labels }: Pick<PullRequest, 'body' | 'labels'>,
  changedFiles: string[]
): string[] {
  if (!changedFiles.some((file) => file.startsWith('src/renderer/'))) return []
  if (labels.some(({ name }) => name === OPT_OUT_LABEL)) return []
  const visibleBody = visibleText(body)
  const missing: string[] = []
  const names = [...visibleBody.matchAll(IMAGE)].map(
    ([tag, markdownAlt]) => markdownAlt ?? /\balt="([^"]*)"/i.exec(tag)?.[1] ?? ''
  )
  for (const moment of ['before', 'after'])
    if (!names.some((name) => new RegExp(`\\b${moment}\\b`, 'i').test(name)))
      missing.push(`a screenshot with "${moment}" in its image name, as in ![panel ${moment}](...)`)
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
  const demos = listDemos()
  for (const name of findUnknownDemos(event.pull_request.body, demos)) {
    console.log(`::error::There is no demo "${name}". Available demos: ${demos.join(', ')}.`)
    process.exitCode = 1
  }
}
