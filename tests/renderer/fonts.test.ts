import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  discoverSystemFonts,
  fontOptions,
  builtInFonts
} from '../../src/renderer/src/components/settings/fonts.ts'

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

test('font options share one limit across groups and search the entire list', () => {
  const fonts = Array.from({ length: 100 }, (_, i) => 'Test ' + i)
  const groups = fontOptions(fonts, '')
  assert.deepEqual(groups[0].items, builtInFonts)
  assert.equal(groups.flatMap((group) => group.items).length, 50)
  assert.deepEqual(fontOptions(fonts, ' TEST 99 '), [{ group: 'System fonts', items: ['Test 99'] }])
})
