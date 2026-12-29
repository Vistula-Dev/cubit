import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

interface Sample {
  date: string
  commit: string
  metrics: Record<string, number>
}

const historyPath = 'output/history.json'
const history: Sample[] = existsSync(historyPath)
  ? JSON.parse(readFileSync(historyPath, 'utf8'))
  : []
const load = <T>(name: string): T => JSON.parse(readFileSync('output/' + name + '.json', 'utf8'))
const samples: Record<string, number>[] = [1, 2, 3].map(
  (index) => load<{ metrics: Record<string, number> }>('sample-' + index).metrics
)
const medians = Object.fromEntries(
  Object.keys(samples[0]).map((key) => [
    key,
    samples.map((sample) => sample[key]).sort((a, b) => a - b)[1]
  ])
)
const metrics: Record<string, number> = {
  ...load<{ sizes: Record<string, number> }>('bundle-metrics').sizes,
  ...load<Record<string, number>>('stress'),
  ...medians,
  installerBytes: Number(readFileSync('output/installer-bytes.txt', 'utf8'))
}
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const previous = history.at(-1)
const first = history.at(-29) ?? history[0]
const lines = [
  '## Nightly performance for ' + commit,
  '',
  '| Metric | Oldest (30 runs) | Previous | Current |',
  '| --- | ---: | ---: | ---: |'
]
for (const [key, value] of Object.entries(metrics)) {
  if (!Number.isFinite(value)) throw new Error('Invalid sample for ' + key)
  lines.push(
    '| ' +
      [key, first?.metrics[key] ?? '—', previous?.metrics[key] ?? '—', value].join(' | ') +
      ' |'
  )
}
history.push({ date: new Date().toISOString(), commit, metrics })
writeFileSync(historyPath, JSON.stringify(history.slice(-90), null, 2) + '\n')
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
console.log(lines.join('\n'))
