# @accesspatch/mcp

MCP server for [AccessPatch](https://github.com/jonkos/accesspatch) so AI coding
agents can scan and fix web accessibility issues locally.

## Run

```bash
npx -y @accesspatch/mcp
```

The server speaks MCP over stdio. For headless browser scans (`render: true` or
`scan_url` with rendering), install Chromium once:

```bash
npx playwright install chromium
```

## Tools

- `scan_url` — fetch and scan one URL (static HTML rules, optional Chromium + axe-core)
- `scan_site` — crawl same-origin pages and scan each one
- `scan_html` — scan an HTML string
- `fix_html` — apply AccessPatch source fixers and return the updated HTML
- `list_fixes` — list fixers with confidence and related rules
- `list_rules` — list WCAG rules with severity and fixability

Fixes are returned as markup to review; nothing is written to disk or merged.

## Client config

Claude Desktop / Cursor style JSON:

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

Claude Code:

```bash
claude mcp add accesspatch -- npx -y @accesspatch/mcp
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.accesspatch]
command = "npx"
args = ["-y", "@accesspatch/mcp"]
```

License: AGPL-3.0.
