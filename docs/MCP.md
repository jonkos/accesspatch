# MCP server

`@accesspatch/mcp` runs an [MCP](https://modelcontextprotocol.io/) server over
stdio so AI coding agents can scan and fix accessibility issues locally.

It is a local tool package: it does not require an AccessPatch account, API
server or database, and it only sees the HTML or URL you give it. Every fix is
returned as markup to review — nothing is written to disk or auto-merged.

## Build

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
| `scan_html` | `html` | Runs the static rule engine on an HTML string and returns issues plus severity totals and fixable count. |
| `fix_html` | `html`, optional `lang`, `title`, `iframeTitle` | Applies AccessPatch source fixers and returns the updated HTML, applied fixer ids and remaining issues. Review the diff before applying. |
| `list_fixes` | — | Lists available fixers with confidence and related rule metadata. |
| `list_rules` | — | Lists WCAG rules with criterion, severity, description and fixability. |

## Client configuration

Use the absolute path to `packages/mcp/dist/cli.js`.

### Claude Desktop

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "accesspatch": {
      "command": "node",
      "args": ["/absolute/path/to/accesspatch/packages/mcp/dist/cli.js"]
    }
  }
}
```

### Cursor

`.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "accesspatch": {
      "command": "node",
      "args": ["/absolute/path/to/accesspatch/packages/mcp/dist/cli.js"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add accesspatch -- node /absolute/path/to/accesspatch/packages/mcp/dist/cli.js
```

### Codex

`~/.codex/config.toml`:

```toml
[mcp_servers.accesspatch]
command = "node"
args = ["/absolute/path/to/accesspatch/packages/mcp/dist/cli.js"]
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
