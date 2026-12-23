import assert from 'node:assert/strict'
import test from 'node:test'
import { parseGitDiff } from '../../src/renderer/src/utils/parseGitDiff.ts'

test('parses unified Git diff lines and line numbers', () => {
  const lines = parseGitDiff(`diff --git a/example.ts b/example.ts
index 1111111..2222222 100644
--- a/example.ts
+++ b/example.ts
@@ -2,3 +2,3 @@
 context
-old
+new
 tail
`)

  assert.deepEqual(
    lines.map(({ kind, oldLine, newLine }) => ({ kind, oldLine, newLine })),
    [
      { kind: 'skip', oldLine: null, newLine: null },
      { kind: 'context', oldLine: 2, newLine: 2 },
      { kind: 'deletion', oldLine: 3, newLine: null },
      { kind: 'addition', oldLine: null, newLine: 3 },
      { kind: 'context', oldLine: 4, newLine: 4 }
    ]
  )
  assert.equal(lines[0].content, '1 line unchanged')
})

test('summarizes gaps between diff hunks', () => {
  const lines = parseGitDiff(`diff --git a/file b/file
@@ -1,2 +1,2 @@
 first
-old
+new
@@ -8,2 +8,2 @@
 later
-before
+after
`)
  assert.deepEqual(
    lines.filter(({ kind }) => kind === 'skip').map(({ content }) => content),
    ['5 lines unchanged']
  )
  assert.equal(
    lines.some(({ content }) => content.startsWith('@@')),
    false
  )
})

test('folds full-context runs while retaining their lines', () => {
  const context = Array.from({ length: 15 }, (_, index) => ` line ${index + 1}`).join('\n')
  const lines = parseGitDiff(
    `diff --git a/file b/file\n@@ -1,16 +1,16 @@\n${context}\n-old\n+new`,
    true
  )
  const gap = lines.find(({ kind }) => kind === 'skip')
  assert.equal(gap?.content, '9 lines unchanged')
  assert.deepEqual(
    gap?.hiddenLines?.map(({ oldLine }) => oldLine),
    [4, 5, 6, 7, 8, 9, 10, 11, 12]
  )
  assert.equal(lines.at(-1)?.kind, 'addition')
})

test('strips diff prefixes and marks the changed part of paired lines', () => {
  const lines = parseGitDiff(`diff --git a/file b/file
@@ -1,4 +1,4 @@
 keep
-const total = 1
+const total = 42
-abc
+xyz
`)
  assert.deepEqual(
    lines.map(({ content, changed }) => ({ content, changed })),
    [
      { content: 'keep', changed: undefined },
      { content: 'const total = 1', changed: { start: 14, end: 15 } },
      { content: 'const total = 42', changed: { start: 14, end: 16 } },
      { content: 'abc', changed: undefined },
      { content: 'xyz', changed: undefined }
    ]
  )
})
