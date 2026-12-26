// eslint-disable-next-line @typescript-eslint/no-require-imports
require('./tests/support/canonicalTemp.cjs')

module.exports = {
  testEnvironment: 'node',
  // On Windows, <rootDir> globs match nothing when the checkout is under a dot folder.
  testMatch: ['**/tests/**/*.jest.ts'],
  testTimeout: 15_000,
  transform: { '^.+\\.tsx?$': '<rootDir>/tests/jest-transform.cjs' }
}
