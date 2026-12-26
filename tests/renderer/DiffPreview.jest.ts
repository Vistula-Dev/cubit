import { initialDiffExpansion } from '../../src/renderer/src/utils/diffExpansion'

function file(name: string, lines: number): { name: string; section: string } {
  return {
    name,
    section: `diff --git a/${name} b/${name}\n@@ -0,0 +1,${lines} @@\n${'+line\n'.repeat(lines)}`
  }
}

test('limits generic expansion and allows an explicitly selected huge file', () => {
  const sections = [
    file('huge', 1001),
    ...Array.from({ length: 7 }, (_, index) => file(String(index), 100))
  ]
  expect([...initialDiffExpansion(sections)]).toEqual([1, 2, 3, 4, 5])
  expect([...initialDiffExpansion(sections, 'huge')]).toEqual([0])
  expect([...initialDiffExpansion([file('a', 300), file('b', 201)])]).toEqual([0])
})
