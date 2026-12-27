# Changelog

## 0.4.0

- Fix dependency vulnerabilities with `npm audit fix` (51 down to 22; the rest need major bumps, done in the next versions).
- Run acceptance tests on LocalStack 4.9, since newer AWS SDK clients talk to SQS with the JSON protocol.
- Fix the import path and the acceptance test link in the README.

dxqueue has no runtime dependencies, so these vulnerabilities were only in the development tooling.
