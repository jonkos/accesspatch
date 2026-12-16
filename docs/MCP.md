# MCP server

`@accesspatch/mcp` ([npm](https://www.npmjs.com/package/@accesspatch/mcp)) runs an
[MCP](https://modelcontextprotocol.io/) server over stdio so AI coding agents can
scan and fix accessibility issues locally.

It is a local tool package: it does not require an AccessPatch account, API
server or database, and it only sees the HTML or URL you give it. Every fix is
returned as markup to review — nothing is written to disk or auto-merged.

## Quick start (npm)

```bash
npx -y @accesspatch/mcp
```

For `scan_url` with `render: true`, install Chromium once:

```bash
npx playwright install chromium
```

## Build from source

```bash
corepack pnpm install
corepack pnpm build
# optional, for scan_url with render=true:
pnpm --filter @accesspatch/scanner exec playwright install chromium
```

The server entry point is `packages/mcp/dist/cli.js`, installed as the
`accesspatch-mcp` bin when the workspace package is linked.

## Tools

| Tool | Arguments | What it does |
|---|---|---|
| `scan_url` | `url`, optional `render` (default `false`), optional `timeoutMs` | Fetches a URL and scans it. Static HTML rules by default; `render: true` uses headless Chromium + axe-core. Works with local dev servers (`http://localhost:...`). |
| `scan_site` | `url`, optional `maxPages` (default `10`, max `50`), optional `timeoutMs` | Crawls same-origin pages breadth-first and scans each with static HTML rules; returns per-page issues, summaries and a combined summary. Works with local dev servers. |
| `scan_html` | `html` | Runs the static rule engine on an HTML string and returns issues plus severity totals and fixable count. |
| `fix_html` | `html`, optional `lang`, `title`, `iframeTitle` | Applies AccessPatch source fixers and returns the updated HTML, applied fixer ids and remaining issues. Review the diff before applying. |
| `list_fixes` | — | Lists available fixers with confidence and related rule metadata. |
| `list_rules` | — | Lists WCAG rules with criterion, severity, description and fixability. |

## Client configuration

With the published package, use `npx -y @accesspatch/mcp`. Local checkout builds
can use the absolute path to `packages/mcp/dist/cli.js` instead.

### Claude Desktop

`claude_desktop_config.json` (npm package):

```json
{
  "mcpServers": {
    "accesspatch": {
      "command": "npx",
      "args": ["-y", "@accesspatch/mcp"]
    }
  }
}
```

Local checkout build: use `"command": "node"` and
`"args": ["/absolute/path/to/accesspatch/packages/mcp/dist/cli.js"]`.

### Cursor

`.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "accesspatch": {
      "command": "npx",
      "args": ["-y", "@accesspatch/mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add accesspatch -- npx -y @accesspatch/mcp
```

Local checkout: `claude mcp add accesspatch -- node /absolute/path/to/accesspatch/packages/mcp/dist/cli.js`.

### Codex

`~/.codex/config.toml`:

```toml
[mcp_servers.accesspatch]
command = "npx"
args = ["-y", "@accesspatch/mcp"]
```

## Example prompts

- "Scan `http://localhost:5173/` with AccessPatch and fix the `image-alt` issues."
- "Run `fix_html` on this component template, show me the diff and re-scan it."
- "List the rules AccessPatch checks for forms."

## Development

```bash
pnpm --filter @accesspatch/mcp build
pnpm --filter @accesspatch/mcp test
```

The test suite covers the exported tool functions and spawns the stdio server
with the official MCP client to verify the tool list and tool calls.

## Publishing (maintainers)

Publish the workspace packages in dependency order after `pnpm build` and
`npm login`:

```bash
pnpm --filter @accesspatch/core publish --access public
pnpm --filter @accesspatch/scanner publish --access public
pnpm --filter @accesspatch/mcp publish --access public
```

`pnpm publish` rewrites `workspace:*` dependencies to the matching package
versions.
