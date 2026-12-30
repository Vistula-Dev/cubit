import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  collectAffectedTests,
  isBroadConfigChange,
  isDocsOnlyChange,
  needsReactCompilerCheck
} from '../../scripts/affected-tests.ts'

test('isDocsOnlyChange identifies documentation and metadata-only edits', () => {
  assert.equal(isDocsOnlyChange([]), false)
  assert.equal(isDocsOnlyChange(['docs/development.md', 'README.md']), true)
  assert.equal(isDocsOnlyChange(['docs/ux-flow-review.md', '.gitignore']), true)
  assert.equal(isDocsOnlyChange(['docs/development.md', 'src/main/index.ts']), false)
})

test('needsReactCompilerCheck only triggers for renderer and compiler-related changes', () => {
  assert.equal(needsReactCompilerCheck(['src/main/index.ts']), false)
  assert.equal(needsReactCompilerCheck(['src/renderer/src/App.tsx']), true)
  assert.equal(needsReactCompilerCheck(['perf-budgets.json']), true)
  assert.equal(needsReactCompilerCheck(['scripts/perf/check-react-compiler.ts']), true)
})

test('isBroadConfigChange detects shared tooling and dependency config files', () => {
  assert.equal(isBroadConfigChange(['package.json']), true)
  assert.equal(isBroadConfigChange(['jest.config.cjs']), true)
  assert.equal(isBroadConfigChange(['src/shared/projects.ts']), false)
})

test('collectAffectedTests resolves direct and transitive dependents and respects caps', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-affected-tests-'))
  try {
    await mkdir(join(root, 'src/shared'), { recursive: true })
    await mkdir(join(root, 'src/main'), { recursive: true })
    await mkdir(join(root, 'tests/shared'), { recursive: true })
    await mkdir(join(root, 'tests/main'), { recursive: true })
    await mkdir(join(root, 'tests/tooling'), { recursive: true })

    await writeFile(join(root, 'src/shared/core.ts'), 'export const value = 1\n')
    await writeFile(
      join(root, 'src/main/service.ts'),
      "import { value } from '../shared/core'\nexport const doubled = value * 2\n"
    )
    await writeFile(
      join(root, 'tests/shared/core.test.ts'),
      "import { value } from '../../src/shared/core.ts'\nvoid value\n"
    )
    await writeFile(
      join(root, 'tests/main/service.test.ts'),
      "import { doubled } from '../../src/main/service.ts'\nvoid doubled\n"
    )
    await writeFile(
      join(root, 'tests/main/service.jest.ts'),
      "import { doubled } from '../../src/main/service'\nvoid doubled\n"
    )
    await writeFile(join(root, 'tests/tooling/unrelated.test.ts'), 'export {}\n')

    // Changing a leaf service affects its direct tests, not core or unrelated tests.
    const servicePlan = collectAffectedTests(root, ['src/main/service.ts'])
    assert.deepEqual(servicePlan.nodeTests, ['tests/main/service.test.ts'])
    assert.deepEqual(servicePlan.jestSuites, ['tests/main/service.jest.ts'])
    assert.equal(servicePlan.truncatedNodeCount, 0)

    // Changing core.ts affects core.test.ts (depth 1) before transitive service.test.ts (depth 2).
    const cappedCorePlan = collectAffectedTests(root, ['src/shared/core.ts'], {
      maxNodeTests: 1,
      maxJestSuites: 1
    })
    assert.deepEqual(cappedCorePlan.nodeTests, ['tests/shared/core.test.ts'])
    assert.equal(cappedCorePlan.totalAffectedNodeTests, 2)
    assert.equal(cappedCorePlan.truncatedNodeCount, 1)
    assert.deepEqual(cappedCorePlan.jestSuites, ['tests/main/service.jest.ts'])

    // Broad config change without direct test edits falls back to tooling/shared smoke tests.
    const configPlan = collectAffectedTests(root, ['package.json'])
    assert.equal(configPlan.broadChange, true)
    assert.deepEqual(configPlan.nodeTests, [
      'tests/shared/core.test.ts',
      'tests/tooling/unrelated.test.ts'
    ])
    assert.deepEqual(configPlan.jestSuites, [])
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
