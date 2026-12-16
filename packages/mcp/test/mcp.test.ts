import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  fixHtmlForAgent,
  listFixesForAgent,
  listRulesForAgent,
  scanHtmlForAgent,
  scanSiteForAgent,
  scanUrlForAgent,
} from '../src/index.js';

const brokenHtml =
  '<html><head><meta name="viewport" content="width=device-width, user-scalable=no"></head><body><main><h1>Hi</h1><img src="a.png"><input type="image" src="go.png" name="go"></main></body></html>';

describe('MCP tool functions', () => {
  it('scans HTML and summarizes by severity', () => {
    const result = scanHtmlForAgent(brokenHtml);
    const ids = result.issues.map((issue) => issue.ruleId);
    expect(ids).toEqual(
      expect.arrayContaining(['image-alt', 'input-image-alt', 'meta-viewport', 'html-has-lang']),
    );
    expect(result.summary.total).toBe(result.issues.length);
    expect(result.summary.fixable).toBeGreaterThanOrEqual(3);
    expect(result.summary.bySeverity.critical).toBeGreaterThanOrEqual(2);
  });

  it('fixes HTML and reports remaining issues', () => {
    const result = fixHtmlForAgent(brokenHtml, { lang: 'en', title: 'Demo' });
    expect(result.applied).toEqual(
      expect.arrayContaining(['image-alt', 'meta-viewport', 'input-image-alt', 'html-has-lang']),
    );
    expect(result.html).toContain('alt="go"');
    expect(result.html).toContain('lang="en"');
    expect(result.remaining.total).toBeLessThan(scanHtmlForAgent(brokenHtml).summary.total);
  });

  it('lists rules and fixers', () => {
    const rules = listRulesForAgent();
    expect(rules.length).toBeGreaterThanOrEqual(14);
    expect(rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'image-alt', wcag: '1.1.1', fixable: true }),
        expect.objectContaining({ id: 'meta-viewport', fixable: true }),
      ]),
    );
    const fixes = listFixesForAgent();
    expect(fixes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'image-alt', confidence: 'medium' }),
        expect.objectContaining({ id: 'meta-viewport', confidence: 'high' }),
      ]),
    );
  });

  it('crawls same-origin pages with scan_site', async () => {
    const server: Server = createServer((request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      if (request.url === '/about') {
        response.end(
          '<!doctype html><html lang="en"><head><title>About</title></head><body><main><h1>About</h1></main></body></html>',
        );
        return;
      }
      response.end(
        '<!doctype html><html lang="en"><head><title>Home</title></head><body><main><a href="/about">About</a><img src="a.png"></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('No server address');
      const result = await scanSiteForAgent(`http://127.0.0.1:${address.port}/`, {
        maxPages: 5,
      });
      expect(result.pages).toHaveLength(2);
      expect(result.totalIssues).toBeGreaterThanOrEqual(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('scans a local URL with static rules', async () => {
    const server: Server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        '<!doctype html><html lang="en"><head><title>MCP local</title></head><body><main><h1>Hi</h1><img src="a.png"></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('No server address');
      const result = await scanUrlForAgent(`http://127.0.0.1:${address.port}/`);
      expect(result.mode).toBe('static');
      expect(result.issues.map((issue) => issue.ruleId)).toContain('image-alt');
      expect(result.summary.fixable).toBeGreaterThanOrEqual(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

const cliPath = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const hasDist = existsSync(cliPath);

(hasDist ? describe : describe.skip)('MCP stdio server', () => {
  let client: Client;

  beforeAll(async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliPath],
    });
    client = new Client({ name: 'accesspatch-test', version: '0.1.0' });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
  });

  it('lists the expected tools', async () => {
    const result = await client.listTools();
    const names = result.tools.map((tool) => tool.name).sort();
    expect(names).toEqual([
      'fix_html',
      'list_fixes',
      'list_rules',
      'scan_html',
      'scan_site',
      'scan_url',
    ]);
    for (const tool of result.tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema).toBeTruthy();
    }
  });

  it('calls scan_html, fix_html and list_rules over stdio', async () => {
    const scanResult = await client.callTool({
      name: 'scan_html',
      arguments: { html: brokenHtml },
    });
    const scanText = (scanResult.content as Array<{ type: string; text?: string }>)[0]?.text ?? '';
    const scan = JSON.parse(scanText) as {
      issues: Array<{ ruleId: string }>;
      summary: { total: number };
    };
    expect(scan.issues.map((issue) => issue.ruleId)).toContain('image-alt');
    expect(scan.summary.total).toBeGreaterThan(0);

    const fixResult = await client.callTool({
      name: 'fix_html',
      arguments: { html: brokenHtml, lang: 'en', title: 'Fixed' },
    });
    const fixText = (fixResult.content as Array<{ type: string; text?: string }>)[0]?.text ?? '';
    const fixed = JSON.parse(fixText) as { html: string; applied: string[] };
    expect(fixed.applied).toEqual(expect.arrayContaining(['image-alt', 'meta-viewport']));
    expect(fixed.html).toContain('alt');

    const rulesResult = await client.callTool({ name: 'list_rules', arguments: {} });
    const rulesText = (rulesResult.content as Array<{ type: string; text?: string }>)[0]?.text ?? '';
    const rules = JSON.parse(rulesText) as Array<{ id: string }>;
    expect(rules.map((rule) => rule.id)).toEqual(
      expect.arrayContaining(['image-alt', 'meta-viewport', 'input-image-alt']),
    );
  });

  it('returns a tool error for an invalid URL', async () => {
    const result = await client.callTool({
      name: 'scan_url',
      arguments: { url: 'not a url' },
    });
    expect(result.isError).toBe(true);
  });
});
