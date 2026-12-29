export interface BundleMetrics {
  sizes: Record<string, number>
  violations: string[]
  chunks: Record<string, number>
}

export interface BundlePolicy {
  maxBytes?: number
  warnBytes?: number
  blockBytes?: number
}

interface BundleResult {
  name: string
  actual: number
  before?: number
  delta?: number
  status: 'pass' | 'warn' | 'fail' | 'info'
  policy: BundlePolicy
}

function measurement(metrics: BundleMetrics, name: string): number {
  const value = metrics.sizes[name]
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error('Missing or invalid bundle measurement for ' + name)
  return value
}

export function compareBundles(
  policies: Record<string, BundlePolicy>,
  current: BundleMetrics,
  base?: BundleMetrics
): { passed: boolean; results: BundleResult[]; violations: string[] } {
  const results = Object.entries(policies).map(([name, policy]) => {
    const actual = measurement(current, name)
    const before = base ? measurement(base, name) : undefined
    const delta = before === undefined ? undefined : actual - before
    const { maxBytes, warnBytes, blockBytes } = policy
    if (
      Object.keys(policy).some((key) => !['maxBytes', 'warnBytes', 'blockBytes'].includes(key)) ||
      Object.values(policy).some((value) => !Number.isSafeInteger(value) || value <= 0) ||
      (maxBytes !== undefined && warnBytes !== undefined) ||
      (warnBytes === undefined) !== (blockBytes === undefined) ||
      (warnBytes !== undefined && blockBytes !== undefined && warnBytes >= blockBytes)
    )
      throw new Error('Invalid growth policy for ' + name)
    let status: BundleResult['status'] = 'info'
    if (maxBytes !== undefined) status = actual > maxBytes ? 'fail' : 'pass'
    else if (delta !== undefined && blockBytes !== undefined && warnBytes !== undefined)
      status = delta >= blockBytes ? 'fail' : delta >= warnBytes ? 'warn' : 'pass'
    return { name, actual, before, delta, status, policy }
  })
  const passed = !current.violations.length && results.every((row) => row.status !== 'fail')
  return { passed, results, violations: current.violations }
}
