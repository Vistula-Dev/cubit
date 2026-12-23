// eslint-disable-next-line @typescript-eslint/no-require-imports
require('./tests/support/canonicalTemp.cjs')

module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.jest.ts'],
  testTimeout: 15_000,
  transform: { '^.+\\.tsx?$': '<rootDir>/tests/jest-transform.cjs' }
}
