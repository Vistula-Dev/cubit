import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findMissingParts } from '../../scripts/check-visual-pr.ts'

const renderer = ['src/renderer/src/App.tsx']
const image = '![Panel](https://example.com/panel.png)'
const steps = '## How to test\r\n\r\n1. Open Settings.\r\n'
const missingCount = (body: string | null, files = renderer, labels: string[] = []): number =>
  findMissingParts({ body, labels: labels.map((name) => ({ name })) }, files).length

test('visible changes need a screenshot and test steps', () => {
  assert.equal(missingCount(null), 2)
  assert.equal(missingCount(image), 1)
  assert.equal(missingCount(steps), 1)
  assert.equal(missingCount(`${image}\r\n\r\n${steps}`), 0)
  assert.equal(missingCount(`<img width="400" src="https://example.com/a.png">\n${steps}`), 0)
})

test('an empty section or hidden template text does not count', () => {
  assert.equal(missingCount(`${image}\n## How to test this change`), 1)
  assert.equal(missingCount(`${image}\n## How to test\n\n## Checked\n\nTests pass.`), 1)
  assert.equal(missingCount(`<!-- ${image}\n${steps} -->`), 2)
})

test('other changes and labelled pull requests are exempt', () => {
  assert.equal(missingCount(null, ['src/main/index.ts', 'docs/development.md']), 0)
  assert.equal(missingCount(null, renderer, ['no-visual-change']), 0)
  assert.equal(missingCount(null, renderer, ['bug']), 2)
})
