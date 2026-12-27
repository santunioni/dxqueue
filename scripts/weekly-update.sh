#!/usr/bin/env bash
# Weekly dependency update: minor/patch bumps + npm audit fixes.
# Majors are left alone on purpose (they need a human look).
# Prints "changed=true|false" for GitHub Actions.
set -euo pipefail

npx --yes npm-check-updates@latest --upgrade --target minor
npm install
npm audit fix || true

if git diff --quiet -- package.json package-lock.json; then
  echo "No dependency changes."
  echo "changed=false" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi

# Gate: same checks as CI. Any failure stops the release.
npx prettier --check .
npm run typecheck
npm run lint
npm run test:unit

VERSION=$(npm version patch --no-git-tag-version | tr -d v)
node -e '
const fs = require("fs")
const v = process.argv[1]
const date = new Date().toISOString().slice(0, 10)
const s = fs.readFileSync("CHANGELOG.md", "utf8")
const entry = `## ${v}\n\nAutomatic weekly update of minor/patch dependencies and audit fixes (${date}).\n\n`
fs.writeFileSync("CHANGELOG.md", s.replace(/^## \d/m, (m) => entry + m))
' "$VERSION"
npx prettier --write CHANGELOG.md package.json >/dev/null

echo "Updated to $VERSION"
echo "changed=true" >> "${GITHUB_OUTPUT:-/dev/null}"
