/** @type {import('jest').Config} */
const project = (displayName, tsconfig, testMatch, extra = {}) => ({
  displayName,
  testEnvironment: 'node',
  testMatch,
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig }] },
  ...extra,
})

module.exports = {
  projects: [
    // Standard (TC39) decorators
    project(
      'standard',
      'tsconfig.test.json',
      ['<rootDir>/src/**/*.unit.ts', '<rootDir>/acceptance/**/*.acceptance.ts'],
      { testPathIgnorePatterns: ['\\.legacy\\.unit\\.ts$'] },
    ),
    // Legacy experimentalDecorators
    project('legacy', 'tsconfig.legacy.json', [
      '<rootDir>/src/**/*.legacy.unit.ts',
    ]),
  ],
}
