import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findMissingParts, findUnknownDemos } from '../../scripts/check-visual-pr.ts'

const renderer = ['src/renderer/src/App.tsx']
const before = '![panel before](https://example.com/1.png)'
const after = '![panel after](https://example.com/2.png)'
const images = `| Before | After |\r\n| --- | --- |\r\n| ${before} | ${after} |`
const steps = '## How to test\r\n\r\n1. Open Settings.\r\n'
const missingCount = (body: string | null, files = renderer, labels: string[] = []): number =>
  findMissingParts({ body, labels: labels.map((name) => ({ name })) }, files).length

test('visible changes need before and after screenshots and test steps', () => {
  assert.equal(missingCount(null), 3)
  assert.equal(missingCount(images), 1)
  assert.equal(missingCount(steps), 2)
  assert.equal(missingCount(`${images}\r\n\r\n${steps}`), 0)
  assert.equal(missingCount(`${after}\n${steps}`), 1)
  assert.equal(missingCount(`Before and after: ![panel](https://example.com/1.png)\n${steps}`), 2)
  const tags = '<img alt="Before" src="1.png"><img src="2.png" alt="After">'
  assert.equal(missingCount(`${tags}\n${steps}`), 0)
})

test('an empty section or hidden template text does not count', () => {
  assert.equal(missingCount(`${images}\n## How to test this change`), 1)
  assert.equal(missingCount(`${images}\n## How to test\n\n## Checked\n\nTests pass.`), 1)
  assert.equal(missingCount(`<!-- ${images}\n${steps} -->`), 3)
})

test('other changes and labelled pull requests are exempt', () => {
  assert.equal(missingCount(null, ['src/main/index.ts', 'docs/development.md']), 0)
  assert.equal(missingCount(null, renderer, ['no-visual-change']), 0)
  assert.equal(missingCount(null, renderer, ['bug']), 3)
})

test('demo commands must name an existing scenario', () => {
  const unknown = (body: string | null): string[] => findUnknownDemos(body, ['planning-error'])
  assert.deepEqual(unknown(null), [])
  assert.deepEqual(unknown('1. Run `pnpm demo planning-error`.\r\n'), [])
  assert.deepEqual(unknown('Run `pnpm demo plan` or pnpm run demo planning-error-2.'), [
    'plan',
    'planning-error-2'
  ])
  assert.deepEqual(unknown('`pnpm demo gone`, then `pnpm demo gone` again'), ['gone'])
  assert.deepEqual(unknown('`pnpm demo <name>` and `pnpm demo` open Cubit'), [])
  assert.deepEqual(unknown('<!-- pnpm demo gone -->'), [])
})
