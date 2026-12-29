import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  boundBranchName,
  fallbackBranchName,
  MAX_BRANCH_NAME_LENGTH,
  normalizeBranchName,
  parseGeneratedBranchName,
  shortenBranchName
} from '../../../src/main/workItems/branchName.ts'

const result = (branch: string, quote?: string, file?: string): string =>
  JSON.stringify({ branch, digitRequirement: quote ? { quote, file } : null })
const repositoryRule = 'Branch names must include the ticket number.'
const projectRule = 'Branch names must include the issue number.'
const patternRule = 'Use feat/<id>-<slug> format.'
const readRepository = async (file: string): Promise<string | null> =>
  file === 'CONTRIBUTING.md' ? repositoryRule : file === 'docs/branching.md' ? patternRule : null

test('normalizes Latin accents and ignores non-Latin characters and unneeded digits', () => {
  assert.equal(
    normalizeBranchName('Cubit/Cr\u00e8me br\u00fbl\u00e9e 123 \u4e2d\u6587'),
    'cubit/creme-brulee'
  )
  assert.equal(normalizeBranchName('Feature/ABC-123', true), 'feature/abc-123')
  assert.equal(normalizeBranchName('\u4e2d\u6587'), '')
  assert.equal(normalizeBranchName('--Fix___Thing--'), 'fix-thing')
})

test('digits require a verified applicable instruction', async () => {
  assert.equal(
    await parseGeneratedBranchName(result('cubit/fix-123'), '', readRepository),
    'cubit/fix'
  )
  assert.equal(
    await parseGeneratedBranchName(
      result('fix-123', repositoryRule, 'CONTRIBUTING.md'),
      '',
      readRepository
    ),
    'fix-123'
  )
  assert.equal(
    await parseGeneratedBranchName(
      result('feat/42-short-slug', patternRule, 'docs/branching.md'),
      '',
      readRepository
    ),
    'feat/42-short-slug'
  )
  assert.equal(
    await parseGeneratedBranchName(
      result('fix-123', repositoryRule, 'CONTRIBUTING.md'),
      'Use short branch names.',
      readRepository
    ),
    'fix'
  )
  assert.equal(
    await parseGeneratedBranchName(result('fix-123', projectRule), projectRule, readRepository),
    'fix-123'
  )
  assert.equal(
    await parseGeneratedBranchName(
      result('fix-123', 'Do not include numbers.'),
      'Do not include numbers.',
      readRepository
    ),
    'fix'
  )
  assert.equal(
    await parseGeneratedBranchName(
      result('fix-123', 'must include ticket number', 'missing.md'),
      '',
      readRepository
    ),
    'fix'
  )
})

test('parses Markdown-fenced JSON and bounds overly long branch names', async () => {
  const fenced = `\`\`\`json\n${result('cubit/improve-branch-names')}\n\`\`\``
  assert.equal(
    await parseGeneratedBranchName(fenced, '', readRepository),
    'cubit/improve-branch-names'
  )

  const verbose =
    'cubit/the-generated-branch-name-is-currently-a-lowercase-version-of-the-work-item-title'
  const boundedGenerated = await parseGeneratedBranchName(result(verbose), '', readRepository)
  assert.ok(boundedGenerated)
  assert.ok(boundedGenerated.length <= MAX_BRANCH_NAME_LENGTH)
  assert.equal(boundedGenerated, 'cubit/the-generated-branch-name-is-currently-a')

  const boundedFallback = fallbackBranchName(
    'The generated branch name is currently a lowercase version of the work item title'
  )
  assert.ok(boundedFallback.length <= MAX_BRANCH_NAME_LENGTH)
  assert.equal(boundedFallback, 'cubit/the-generated-branch-name-is-currently-a')

  const singleLongToken = boundBranchName(`cubit/${'a'.repeat(80)}`)
  assert.equal(singleLongToken.length, MAX_BRANCH_NAME_LENGTH)
  assert.ok(singleLongToken.startsWith('cubit/'))
})

test('invalid responses are rejected and shortening keeps whole words', async () => {
  for (const response of ['invalid', result(''), result('Here is a branch'), result('123')]) {
    assert.equal(await parseGeneratedBranchName(response, '', readRepository), null)
  }
  assert.equal(shortenBranchName('cubit/one-two-three'), 'cubit/one-two')
  assert.equal(shortenBranchName('cubit/one'), null)
})

test('normalized branch names satisfy Git syntax', async () => {
  const git = promisify(execFile)
  const name = normalizeBranchName('Cubit/Cr\u00e8me br\u00fbl\u00e9e')
  assert.equal((await git('git', ['check-ref-format', '--branch', name])).stdout.trim(), name)
})
