import assert from 'node:assert/strict'
import { test } from 'node:test'
import { discoverSystemFonts } from '../../src/renderer/src/components/settings/fonts.ts'

test('system font discovery deduplicates families, excludes built-ins, and sorts names', async () => {
  assert.deepEqual(
    await discoverSystemFonts({
      queryLocalFonts: async () => [
        { family: 'Zed' },
        { family: 'Inter' },
        { family: 'Arial' },
        { family: 'Arial' }
      ]
    }),
    ['Arial', 'Zed']
  )
})

test('system font discovery tolerates unsupported or denied access', async () => {
  assert.deepEqual(await discoverSystemFonts({}), [])
  assert.deepEqual(
    await discoverSystemFonts({
      queryLocalFonts: async () => {
        throw new Error('Permission denied')
      }
    }),
    []
  )
})
