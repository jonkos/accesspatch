import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  fixHtmlForAgent,
  listFixesForAgent,
  listRulesForAgent,
  scanHtmlForAgent,
  scanUrlForAgent,
} from './index.js';

function textResult(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

function errorResult(err: unknown) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: err instanceof Error ? err.message : String(err),
      },
    ],
  };
}

export function createAccessPatchMcpServer(): McpServer {
  const server = new McpServer({
    name: 'accesspatch',
    version: '0.1.0',
  });

  server.registerTool(
    'scan_url',
    {
      title: 'Scan a URL for accessibility issues',
      description:
        'Fetch a URL and scan it for WCAG 2.2 AA issues. Uses static HTML rules by default; set render=true to use headless Chromium + axe-core (requires Playwright Chromium installed). Works with local dev servers.',
      inputSchema: z.object({
        url: z.string().describe('http:// or https:// URL to scan'),
        render: z
          .boolean()
          .optional()
          .describe('Use headless Chromium + axe-core instead of static HTML rules (default false)'),
        timeoutMs: z.number().int().positive().max(120000).optional().describe('Timeout in milliseconds'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ url, render, timeoutMs }) => {
      try {
        return textResult(await scanUrlForAgent(url, { render, timeoutMs }));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'scan_html',
    {
      title: 'Scan HTML for accessibility issues',
      description:
        'Scan an HTML string with the AccessPatch static rule engine and return issues with WCAG, severity, selector and fixability.',
      inputSchema: z.object({
        html: z.string().describe('HTML markup to scan'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ html }) => {
      try {
        return textResult(scanHtmlForAgent(html));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'fix_html',
    {
      title: 'Apply safe accessibility fixes to HTML',
      description:
        'Apply AccessPatch source fixers to an HTML string and return the updated HTML, applied fixer ids and remaining issues. Never auto-merges; caller should review the diff.',
      inputSchema: z.object({
        html: z.string().describe('HTML markup to fix'),
        lang: z.string().optional().describe('Language value for <html lang> (e.g. "en")'),
        title: z.string().optional().describe('Title to use when <title> is missing or empty'),
        iframeTitle: z
          .string()
          .optional()
          .describe('Title to add to iframes without one (default "Embedded content")'),
      }),
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async ({ html, lang, title, iframeTitle }) => {
      try {
        return textResult(fixHtmlForAgent(html, { lang, title, iframeTitle }));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'list_fixes',
    {
      title: 'List AccessPatch fixers',
      description: 'List the source-code fixers AccessPatch can apply, with confidence and related rule metadata.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => textResult(listFixesForAgent()),
  );

  server.registerTool(
    'list_rules',
    {
      title: 'List AccessPatch rules',
      description: 'List the WCAG rules AccessPatch checks, with WCAG criterion, severity, description and fixability.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => textResult(listRulesForAgent()),
  );

  return server;
}
