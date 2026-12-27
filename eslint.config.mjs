import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist/**', '**/*.d.ts', 'jest.config.js', 'eslint.config.mjs'] },
  eslint.configs.recommended,
  {
    // Library code: the strictest type-aware rules
    files: ['src/**/*.ts'],
    ignores: ['**/*.unit.ts'],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Both `type` and `interface` are fine here
      '@typescript-eslint/consistent-type-definitions': 'off',
    },
  },
  {
    // Tests: strict, without the type-aware rules that fight Jest mocks
    files: ['**/*.unit.ts', 'acceptance/**/*.ts'],
    extends: [tseslint.configs.strict],
    rules: {
      // Fine in tests: a wrong guess fails the test anyway
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
)
