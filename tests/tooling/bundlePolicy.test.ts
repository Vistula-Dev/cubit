import assert from 'node:assert/strict'
import test from 'node:test'
import { compareBundles, type BundleMetrics } from '../../scripts/perf/bundlePolicy.ts'
import { staticImports, type RendererChunk } from '../../scripts/perf/rendererEntryModules.ts'

const growth = { main: { warnBytes: 25, blockBytes: 100 } }
function sample(main: number): BundleMetrics {
  return { sizes: { main }, violations: [], chunks: {} }
}

test('growth thresholds include the boundary and only compare changes', () => {
  const base = sample(1000000)
  for (const [delta, status] of [
    [-1, 'pass'],
    [24, 'pass'],
    [25, 'warn'],
    [99, 'warn'],
    [100, 'fail']
  ] as const) {
    const result = compareBundles(growth, sample(base.sizes.main + delta), base)
    assert.equal(result.results[0].status, status)
    assert.equal(result.passed, status !== 'fail')
  }
  assert.equal(compareBundles(growth, base).results[0].status, 'info')
  assert.equal(compareBundles({ main: {} }, base, sample(1)).results[0].status, 'info')
})

test('absolute limits and architecture checks apply even without a baseline', () => {
  const limit = { main: { maxBytes: 10 } }
  assert.equal(compareBundles(limit, sample(10)).passed, true)
  assert.equal(compareBundles(limit, sample(11)).passed, false)
  assert.equal(compareBundles(limit, { ...sample(5), violations: ['eager feature'] }).passed, false)
  assert.throws(() => compareBundles(growth, sample(3), { ...sample(1), sizes: {} }))
  assert.throws(() => compareBundles(growth, sample(NaN)))
  assert.throws(() => compareBundles({ main: { warnBytes: 10 } }, sample(10)))
  assert.throws(() => compareBundles({ main: { warnBytes: 10, blockBytes: 5 } }, sample(10)))
})

test('startup follows transitive static imports once and excludes worker-only and lazy code', () => {
  const chunk = (fileName: string, imports: string[] = [], isEntry = false): RendererChunk => ({
    fileName,
    imports,
    isEntry,
    modules: {}
  })
  const main = chunk('main', ['one', 'shared'], true)
  const files = [
    main,
    chunk('one', ['shared']),
    chunk('shared', ['one']),
    chunk('worker', ['other'], true),
    chunk('other'),
    chunk('lazy')
  ]
  assert.deepEqual(staticImports(files, [main]), new Set(['main', 'one', 'shared']))
})
