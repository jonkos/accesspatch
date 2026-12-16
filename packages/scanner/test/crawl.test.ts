import { describe, it, expect } from 'vitest';
import { extractLinks } from '@accesspatch/core';
import { crawlSite } from '../src/crawl.js';

describe('extractLinks', () => {
  it('resolves same-origin links and skips fragments and non-http links', () => {
    const html = `<a href="/a">A</a><a href="#x">Top</a><a href="mailto:a@example.com">Mail</a><a href="https://other.test/">Other</a><a href="/a#frag">A again</a>`;
    expect(extractLinks(html, 'https://site.test/page')).toEqual([
      'https://site.test/a',
      'https://other.test/',
    ]);
  });
});

describe('crawlSite', () => {
  it('crawls same-origin pages breadth-first and summarizes issues', async () => {
    const pages: Record<string, string> = {
      'https://site.test/': '<html lang="en"><head><title>Home</title></head><body><a href="/about">About</a><a href="https://other.test/">Other</a><img src="x.png"></body></html>',
      'https://site.test/about': '<html lang="en"><head><title>About</title></head><body><a href="/">Home</a><button></button></body></html>',
    };
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      await Promise.resolve();
      return pages[url]
        ? new Response(pages[url], { status: 200, headers: { 'content-type': 'text/html' } })
        : new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const result = await crawlSite('https://site.test/', { maxPages: 5, fetchImpl });
    expect(result.pages.map((page) => page.url)).toEqual([
      'https://site.test/',
      'https://site.test/about',
    ]);
    expect(result.totalIssues).toBe(2);
    expect(result.truncated).toBe(false);

    const limited = await crawlSite('https://site.test/', { maxPages: 1, fetchImpl });
    expect(limited.pages).toHaveLength(1);
    expect(limited.truncated).toBe(true);
  });
});
