# AccessPatch

**Open-source accessibility that actually fixes your code — not an overlay.**

AccessPatch finds WCAG 2.2 AA issues on your site, opens pull requests that fix
them in your source code, keeps monitoring for regressions, and produces dated
compliance evidence (EAA / EN 301 549 / ADA).

> Early development (v0.1). The rule engine and CLI are scaffolded. The GitHub
> App, dashboard and continuous monitoring are next — see [docs/SPEC.md](docs/SPEC.md).

## Why AccessPatch

Accessibility "widgets" inject a script at page load. They do not change your
source, and they do not hold up against legal scrutiny. Scanners tell you what
is wrong but leave the fixing to you.

AccessPatch does the fixing in your repository:

- **Fixes live in your code.** A pull request, reviewed by a human, merged into
  your branch. If you cancel any hosted plan, the fixes stay.
- **You can self-host.** The core is open source under AGPL-3.0.
- **Continuous monitoring.** Scheduled scans catch regressions.
- **Compliance evidence.** Dated, per-page reports mapped to WCAG 2.2 AA and EAA.

## Current features (v0.1 → v0.2)

- Rule engine with a first set of WCAG rules:
  `html-has-lang`, `document-title`, `image-alt`, `link-name`, `button-name`, `form-label`
- **Playwright + axe-core URL scanner** (`packages/scanner`): renders pages in
  headless Chromium and runs axe-core, mapped to WCAG issues
- **Fixers**: `fixImageAlt` adds an empty `alt` attribute to images missing one;
  `fixHtmlLang` sets `lang` when an explicit language is provided;
  `fixDocumentTitle` adds or fills `<title>`; `fixHtml` applies all available fixers
- `accesspatch scan <url|file> [--render] [--json]` CLI
- `accesspatch fix <file|dir> [--write]` CLI
- **English landing site** in `apps/site` (deployed to GitHub Pages)
- GitHub Action (`.github/workflows/accesspatch-fix.yml`) that runs the fixer and
  opens a pull request
- Unit tests

## Quick start

Requires Node 22 and pnpm 10 (both available through corepack).

```bash
corepack pnpm install
corepack pnpm build
corepack pnpm test

# once, for the browser-based scanner:
pnpm --filter @accesspatch/scanner exec playwright install chromium

# scan a local HTML file (static rules) or a URL
node apps/cli/dist/index.js scan examples/bad.html
node apps/cli/dist/index.js scan https://example.com --json

# scan in a real browser with axe-core
node apps/cli/dist/index.js scan examples/bad.html --render
node apps/cli/dist/index.js scan https://example.com --render --json

# apply available fixes (dry run first; add --write to apply)
node apps/cli/dist/index.js fix examples/bad.html
node apps/cli/dist/index.js fix examples/bad.html --write
```

The `scan` command exits with code `1` when issues are found (useful in CI).

## Repo layout

```
packages/core     rule engine, rules, fixers (WCAG checks over parsed HTML)
packages/scanner  Playwright + axe-core URL scanner
packages/store    persistence: in-memory + Postgres repositories, migrations
apps/cli          `accesspatch` command line tool
apps/site         English landing site (static HTML/CSS)
docs/PLAN.md      build plan and subgoals
docs/SPEC.md      product and MVP specification
```

## Roadmap

- **v0.1** — rule engine, first rules, CLI, tests (done)
- **v0.2** — Playwright + axe-core scanner, fix command, GitHub Action, landing
  site (in progress; dashboard pending)
- **v0.3** — continuous monitoring, compliance reports, self-host Docker Compose
- **v1.0** — agency white-label, more fix types, CMS integrations

## License

AGPL-3.0. See [LICENSE](LICENSE).
