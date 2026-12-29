import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { listDemos } from './demo.ts'
import { gitRaw, parseNullSeparatedPaths } from './hook-utils.ts'

const OPT_OUT_LABEL = 'no-visual-change'
const IMAGE = /!\[([^\]]*)\]\([^)\s]+|<img\s[^>]*>/gi
const DEMO_COMMAND = /\bpnpm (?:run )?demo[ \t]+(\w[\w-]*)/g
const NO_DEMO = /^[\s>*_-]*no demo:[*_]*[ \t]*\w/im
const DEMO_FOLDER = 'e2e/demos/'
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

/** Lists what is wrong with the demos of a pull request. `own` holds the ones it adds or changes. */
export function findDemoProblems(
  body: string | null,
  changedFiles: string[],
  { own, all }: { own: string[]; all: string[] }
): string[] {
  const text = visibleText(body)
  const named = new Set([...text.matchAll(DEMO_COMMAND)].map(([, name]) => name))
  const problems = [...named]
    .filter((name) => !all.includes(name))
    .map((name) => `There is no demo "${name}". Available demos: ${all.join(', ') || 'none'}.`)
  if (changedFiles.some((file) => file.startsWith('src/')) && !named.size && !NO_DEMO.test(text))
    problems.push(
      'This pull request changes src, so its description needs a "pnpm demo <name>" command, or a line "No demo: <reason>" if the change is easy to reach by hand or has no visible effect.'
    )
  if (own.length > 0)
    for (const name of all.filter((demo) => !own.includes(demo)))
      problems.push(
        `${DEMO_FOLDER}${name}.ts belongs to an earlier pull request. Delete it, and anything in the fake Codex that only it used.`
      )
  return problems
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
  const range = `${base.sha}...${head.sha}`
  const changedFiles = (...options: string[]): string[] => {
    const diff = gitRaw(process.cwd(), ['diff', '--name-only', '-z', ...options, range])
    if (diff === null) throw new Error('Could not list the changed files.')
    return parseNullSeparatedPaths(diff)
  }
  const changed = changedFiles()
  const missing = findMissingParts(event.pull_request, changed)
  for (const part of missing)
    console.log(`::error::This pull request changes src/renderer, so it needs ${part}.`)
  if (missing.length > 0) {
    console.log(
      `Edit the description, or add the ${OPT_OUT_LABEL} label if nothing looks different.`
    )
    process.exitCode = 1
  }
  const ownDemos = changedFiles('--diff-filter=d')
    .filter((file) => file.startsWith(DEMO_FOLDER))
    .map((file) => basename(file, '.ts'))
  const demos = { own: ownDemos, all: listDemos() }
  for (const problem of findDemoProblems(event.pull_request.body, changed, demos)) {
    console.log(`::error::${problem}`)
    process.exitCode = 1
  }
}
