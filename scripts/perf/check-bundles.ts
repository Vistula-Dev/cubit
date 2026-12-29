import { appendFileSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { compareBundles, type BundleMetrics, type BundlePolicy } from './bundlePolicy.ts'

const { values } = parseArgs({
  options: { current: { type: 'string' }, base: { type: 'string' }, json: { type: 'boolean' } }
})
const load = (file: string): BundleMetrics => JSON.parse(readFileSync(file, 'utf8'))
const { bundles } = JSON.parse(readFileSync('perf-budgets.json', 'utf8')) as {
  bundles: Record<string, BundlePolicy>
}
const current = load(values.current ?? 'output/bundle-metrics.json')
const report = compareBundles(bundles, current, values.base ? load(values.base) : undefined)
const format = (bytes?: number): string =>
  bytes === undefined ? '—' : bytes.toLocaleString('en-US')
const lines = [
  '## Bundle performance (bytes)',
  '',
  '| Metric | Base | Current | Change | Limit or warning / block | Result |',
  '| --- | ---: | ---: | ---: | ---: | --- |'
]
for (const { name, before, actual, delta, status, policy } of report.results) {
  const limits =
    policy.blockBytes === undefined
      ? format(policy.maxBytes)
      : '+' + format(policy.warnBytes) + ' / +' + format(policy.blockBytes)
  lines.push(
    '| ' +
      [
        name,
        format(before),
        format(actual),
        (delta && delta > 0 ? '+' : '') + format(delta),
        limits,
        status
      ].join(' | ') +
      ' |'
  )
  if (status === 'warn' && process.env.GITHUB_ACTIONS && !values.json)
    console.log('::warning::' + name + ' grew by ' + delta + ' bytes')
}
if (!values.base) lines.push('', 'No baseline supplied. Growth metrics are informational.')
if (report.violations.length)
  lines.push(
    '',
    'Unexpected static imports at startup:',
    ...report.violations.map((id) => ' - ' + id)
  )
lines.push(
  '',
  'Largest emitted JavaScript chunks',
  '',
  ...Object.entries(current.chunks)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([file, size]) => '- ' + file + ' (' + format(size) + ' bytes)')
)
const summary = lines.join('\n') + '\n'
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
console.log(values.json ? JSON.stringify(report, null, 2) : summary)
if (!report.passed) process.exitCode = 1
