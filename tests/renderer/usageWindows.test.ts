import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allowanceUnavailable,
  usageWindows,
  oldestUsageReadAt
} from '../../src/renderer/src/components/settings/usageWindows.ts'
import type { ProviderStatus } from '../../src/shared/providers.ts'

test('usage projection keeps provider names, oldest timestamp and unknown readings', () => {
  const status = {
    allowance: {
      groups: [
        {
          id: 'plan',
          name: null,
          kind: 'plan',
          windows: [
            {
              id: 'primary',
              name: 'Provider window',
              usedPercent: 0,
              windowDurationMins: 300,
              resetsAt: null,
              readAt: '2026-01-02T00:00:00.000Z'
            },
            {
              id: 'secondary',
              name: null,
              usedPercent: 25,
              windowDurationMins: 10080,
              resetsAt: null,
              readAt: '2026-01-01T00:00:00.000Z'
            }
          ]
        }
      ]
    }
  } as ProviderStatus
  const windows = usageWindows(status)
  assert.equal(windows[0].name, 'Provider window')
  assert.equal(oldestUsageReadAt(windows), '2026-01-01T00:00:00.000Z')
  assert.deepEqual(usageWindows({ allowance: null } as ProviderStatus), [])
})

test('an empty usage view still says why there are no limits', () => {
  const describe = (reason?: string): string =>
    allowanceUnavailable(
      { id: 'codex', allowanceStatus: reason ? { reason } : null } as ProviderStatus,
      'Nothing reported.'
    )
  assert.equal(describe(), 'Nothing reported.')
  assert.equal(describe('apiKey'), 'This Codex account has no subscription limits.')
  assert.match(describe('failed'), /unavailable for this account/)
})
