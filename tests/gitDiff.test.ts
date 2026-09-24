import assert from 'node:assert/strict'
import test from 'node:test'
import { parseGitDiff } from '../src/renderer/src/utils/parseGitDiff.ts'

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
      { kind: 'file', oldLine: null, newLine: null },
      { kind: 'metadata', oldLine: null, newLine: null },
      { kind: 'metadata', oldLine: null, newLine: null },
      { kind: 'metadata', oldLine: null, newLine: null },
      { kind: 'hunk', oldLine: null, newLine: null },
      { kind: 'context', oldLine: 2, newLine: 2 },
      { kind: 'deletion', oldLine: 3, newLine: null },
      { kind: 'addition', oldLine: null, newLine: 3 },
      { kind: 'context', oldLine: 4, newLine: 4 }
    ]
  )
})
