# Changelog

## Automation

Every Monday the publish workflow bumps minor/patch dependencies, applies `npm audit fix`, runs the checks and, if anything changed, commits a patch version to main and publishes it. Major bumps are left for a human. It can also be started by hand from the Actions tab (`workflow_dispatch`).

## 0.8.0

Stricter and simpler types. Your code does not need changes.

- The SQS options (`sqsClient`, `onProcessingError`, `consumerWrapper` and the others) now use the real `@aws-sdk/client-sqs` types. They used to be `any`. The import is type-only, so the SDK is still only needed if you use the SQS backend. If you don't install the SDK, keep `skipLibCheck` on.
- `message` accepts only `decode` or only `encode`; the other one defaults to JSON.
- Optional options accept `undefined`, so projects with `exactOptionalPropertyTypes` work.
- The library compiles with `strict` and no exceptions, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`, `noImplicitOverride`, `noUnusedLocals` and `noUnusedParameters`. ESLint uses the type-aware `strict` rules and bans `any`.
- The decorator internals no longer use `any` or helper classes, and tests check at compile time that inferred types are not `any`.

## 0.7.0

The `@Queue` decorator no longer needs the class and the method name.

- Write `@Queue((self) => ({ ... }))`. `self` and the method parameters (for example in `createGroupId`) are inferred from the decorated method.
- Works with TypeScript's standard decorators (TypeScript 5+, no `experimentalDecorators` needed) and still works with `experimentalDecorators`.
- `@Queue<Domain, 'doSomething'>(...)` still compiles and is marked deprecated.
- Tests run in both decorator modes, and include compile-time checks of the inferred types.

## 0.6.0

TypeScript 6 and a modern build. Your code does not need changes unless you import internal files.

- TypeScript 5.9 → 6.0, with a tsconfig that is ready for TypeScript 7 (no deprecated options).
- Compiles to ES2023 with `module: nodenext`. Requires Node 20 or newer (`engines` field), the same as the current AWS SDK.
- Fixes class fields that read constructor parameters before they were set, which breaks under modern class field semantics.
- `package.json` now has an `exports` map. Import from `dxqueue` only; deep imports like `dxqueue/dist/...` are blocked.
- `@aws-sdk/client-sqs` is declared as an optional peer dependency.
- Ships declaration maps and the sources they point to.

## 0.5.0

Development tooling moved to current major versions. The published JavaScript is the same as 0.4.0.

- Jest 29 → 30, ESLint 8 → 10 (flat config with `typescript-eslint` 8), Husky 8 → 9, dd-trace 4 → 6, npm-check-updates 16 → 23, @types/node 20 → 24, TypeScript 5.1 → 5.9.
- The npm package now ships only `dist` (it used to ship sources, tests and CI files too), so it is about 4x smaller.
- CI runs on Node 24 and lints the code.
- Remaining audit warnings (18 moderate) are inside Jest's own dependencies and have no fix yet.

## 0.4.0

- Fix dependency vulnerabilities with `npm audit fix` (51 down to 22; the rest need major bumps, done in the next versions).
- Run acceptance tests on LocalStack 4.9, since newer AWS SDK clients talk to SQS with the JSON protocol.
- Fix the import path and the acceptance test link in the README.

dxqueue has no runtime dependencies, so these vulnerabilities were only in the development tooling.
