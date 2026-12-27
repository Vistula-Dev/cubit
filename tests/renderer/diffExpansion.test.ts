import assert from 'node:assert/strict'
import test from 'node:test'
import {
  initialDiffExpansion,
  splitGitDiffSections,
  summarizeGitDiff
} from '../../src/renderer/src/utils/diffExpansion.ts'

function file(name: string, lines: number): { name: string; section: string } {
  return {
    name,
    section: `diff --git a/${name} b/${name}\n@@ -0,0 +1,${lines} @@\n${'+line\n'.repeat(lines)}`
  }
}

test('splits diff sections and counts additions, deletions, and rows without full parsing', () => {
  const diff = [
    'diff --git a/one.ts b/one.ts',
    'index 111..222 100644',
    '--- a/one.ts',
    '+++ b/one.ts',
    '@@ -1,3 +1,3 @@',
    ' context',
    '-old',
    '+new',
    'diff --git a/two.ts b/two.ts',
    '@@ -0,0 +1,2 @@',
    '+first',
    '+second'
  ].join('\n')
  const sections = splitGitDiffSections(diff)
  assert.deepEqual(
    sections.map(({ name }) => name),
    ['one.ts', 'two.ts']
  )
  assert.deepEqual(summarizeGitDiff(sections[0].section), { added: 1, removed: 1, lines: 3 })
  assert.deepEqual(summarizeGitDiff(sections[1].section), { added: 2, removed: 0, lines: 2 })
})

test('limits generic expansion, skips leading oversized files, and allows an explicitly selected huge file', () => {
  const sections = [
    file('huge', 1001),
    ...Array.from({ length: 7 }, (_, index) => file(String(index), 100))
  ]
  assert.deepEqual([...initialDiffExpansion(sections)], [1, 2, 3, 4, 5])
  assert.deepEqual([...initialDiffExpansion(sections, 'huge')], [0])
  assert.deepEqual([...initialDiffExpansion([file('a', 300), file('b', 201)])], [0])
  assert.deepEqual([...initialDiffExpansion([file('medium', 600), file('small', 100)])], [1])
})
