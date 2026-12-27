// eslint-disable-next-line @typescript-eslint/no-require-imports
require('./tests/support/canonicalTemp.cjs')

module.exports = {
  testEnvironment: 'node',
  cacheDirectory: '<rootDir>/node_modules/.cache/jest',
  // On Windows, <rootDir> globs match nothing when the checkout is under a dot folder.
  testMatch: ['**/tests/**/*.jest.ts'],
  testPathIgnorePatterns: [
    '/node_modules/',
    '<rootDir>/dist/',
    '<rootDir>/out/',
    '<rootDir>/output/'
  ],
  modulePathIgnorePatterns: ['<rootDir>/dist/', '<rootDir>/out/', '<rootDir>/output/'],
  testTimeout: 15_000,
  transform: { '^.+\\.tsx?$': '<rootDir>/tests/jest-transform.cjs' }
}
