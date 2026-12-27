import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectSearchResults,
  matchSearch,
  matchSearchContent,
  searchSnippet
} from '../../src/shared/search.ts'

test('search prefers literal matches and supports ordered, case-insensitive fuzzy characters', () => {
  assert.deepEqual(matchSearch('Hello world', 'hell wld'), [0, 1, 2, 3, 5, 6, 9, 10])
  assert.deepEqual(matchSearch('a long gap abc', 'ABC'), [11, 12, 13])
  assert.equal(matchSearch('hello world', 'world hello'), null)
  assert.equal(matchSearch('hello world', '  '), null)
  assert.equal(matchSearch('hello world', '*world'), null)
})

test('content snippets have three words of context and highlight the actual match', () => {
  const content = 'zero one two three hello world four five six seven'
  const snippet = searchSnippet(content, matchSearch(content, 'hello world')!)
  assert.equal(
    snippet.map(({ text }) => text).join(''),
    '...one two three hello world four five six...'
  )
  assert.equal(
    snippet
      .filter(({ highlighted }) => highlighted)
      .map(({ text }) => text)
      .join(''),
    'hello world'
  )
  const fuzzy = matchSearchContent('Other', [content], 'hell wld')!
  assert.equal(
    fuzzy
      .snippet!.filter(({ highlighted }) => highlighted)
      .map(({ text }) => text)
      .join(''),
    'hell wld'
  )
})

test('snippets respect content boundaries and title matches suppress snippets', () => {
  assert.deepEqual(matchSearchContent('Hello world', ['hello world'], 'hello'), {})
  assert.equal(matchSearchContent('Other', ['hello', 'world'], 'hello world'), null)
  const snippet = matchSearchContent('Other', ['hello world'], 'hello')!.snippet!
  assert.equal(snippet.map(({ text }) => text).join(''), 'hello world')
  assert.equal(matchSearchContent('Other', ['unrelated'], 'hello'), null)
})

test('fuzzy matches allow at most five skipped characters and retry later starting points', () => {
  assert.deepEqual(matchSearch('a12345b', 'ab'), [0, 6])
  assert.equal(matchSearch('a123456b', 'ab'), null)
  assert.deepEqual(matchSearch('a123456a12b', 'ab'), [7, 10])
  assert.equal(matchSearch('a12345b123456c', 'abc'), null)
  assert.deepEqual(matchSearch('a12345b12345c', 'abc'), [0, 6, 12])
})

test('disabling fuzzy search requires a literal substring in names and content', () => {
  assert.equal(matchSearch('Hello world', 'hell wld', false), null)
  assert.deepEqual(matchSearch('Hello world', 'WORLD', false), [6, 7, 8, 9, 10])
  assert.equal(matchSearchContent('Other', ['Hello world'], 'hell wld', false), null)
  assert.ok(matchSearchContent('Other', ['Hello world'], 'world', false)?.snippet)
})

test('snippet context remains bounded for very long words', () => {
  const content = `${'a'.repeat(10000)} MATCH ${'b'.repeat(10000)}`
  const snippet = searchSnippet(content, matchSearch(content, 'MATCH')!)
  const text = snippet.map((fragment) => fragment.text).join('')
  assert.ok(text.length <= 1035)
  assert.ok(text.startsWith('...'))
  assert.ok(text.endsWith('...'))
})

test('search results stop after fifty matches and report that more exist', () => {
  let visited = 0
  const { results, truncated } = collectSearchResults(
    Array.from({ length: 200 }, (_, index) => index),
    (value) => {
      visited++
      return value % 2 === 0 ? value : null
    }
  )
  assert.equal(results.length, 50)
  assert.equal(results[49], 98)
  assert.equal(truncated, true)
  assert.equal(visited, 101)
  assert.deepEqual(
    collectSearchResults([1, 2], (value) => value, 2),
    { results: [1, 2], truncated: false }
  )
})
