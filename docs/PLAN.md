# AccessPatch — build plan

Main goal: ship the complete AccessPatch application (self-hostable, open source,
hosted SaaS-ready).

## Subgoals

1. [x] Expand auto-fixers: `fixHtmlLang`, `fixDocumentTitle`, fixer metadata,
       CLI `--lang` / `--title`, tests
2. [x] Persistence package `packages/store`: domain types, repository interface,
       in-memory + Postgres implementations, migrations, scan-result merge with
       regression tracking, tests
3. [x] API app `apps/api` (Fastify + Zod + auth): projects, targets, scans,
       issues, fixes, reports; serves dashboard
4. [x] Scan runner + continuous monitoring: run scans (static + render), store
       results, schedule daily/weekly, regression history
5. [ ] Dashboard `apps/web` (React + Vite): projects, targets, scans, issues,
       fixes, reports
6. [ ] GitHub integration: GitHub App / PR-based fixes for fixable rules
       (Octokit), webhook, tests and docs
7. [x] Compliance reports: HTML report mapped to WCAG 2.2 AA, EAA/EN 301 549
       and ADA
8. [ ] Agency white-label: per-project branding + shareable client report links
9. [ ] Self-host deployment: Dockerfiles, Docker Compose (api, web, postgres,
       worker), docs
10. [ ] Polish: update landing site, README, SPEC; final build/tests/CI
