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

## Current features (v0.1)

- Rule engine with a first set of WCAG rules:
  `html-has-lang`, `document-title`, `image-alt`, `link-name`, `button-name`, `form-label`
- One auto-fixer: `fixImageAlt` (adds `alt=""` to images missing `alt`)
- `accesspatch scan <url|file> [--json]` CLI
- Unit tests

## Quick start

Requires Node 22 and pnpm 10 (both available through corepack).

```bash
corepack pnpm install
corepack pnpm build
corepack pnpm test

# scan a local HTML file or a URL
node apps/cli/dist/index.js scan examples/bad.html
node apps/cli/dist/index.js scan https://example.com --json
```

The CLI exits with code `1` when issues are found (useful in CI).

## Repo layout

```
packages/core   rule engine, rules, fixers (WCAG checks over parsed HTML)
apps/cli        `accesspatch` command line tool
docs/SPEC.md    product and MVP specification
```

## Roadmap

- **v0.1** (current) — rule engine, first rules, CLI, tests
- **v0.2** — GitHub App, pull-request fixes, dashboard
- **v0.3** — continuous monitoring, compliance reports, self-host Docker Compose
- **v1.0** — agency white-label, more fix types, CMS integrations

## License

AGPL-3.0. See [LICENSE](LICENSE).
