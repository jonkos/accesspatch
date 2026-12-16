# @accesspatch/mcp

MCP (Model Context Protocol) server exposing AccessPatch accessibility tools to
AI coding agents over stdio.

Tools: `scan_url`, `scan_html`, `fix_html`, `list_fixes`, `list_rules`.

```bash
pnpm --filter @accesspatch/mcp build
node packages/mcp/dist/cli.js
```

See [docs/MCP.md](../../docs/MCP.md) for client configuration.
