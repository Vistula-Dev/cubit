import assert from 'node:assert/strict'
import test from 'node:test'
import {
  matchSearch,
  matchSearchContent,
  searchSnippet
} from '../../src/renderer/src/components/sidebar/search.ts'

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
