import { describe, it, expect } from 'vitest';
import { applyFixesToWordPress, createWordPressClient } from '../src/index.js';

const pageContent =
  '<html lang="en"><head><title>Home</title></head><body><main><img src="a.png"></main></body></html>';

describe('applyFixesToWordPress', () => {
  it('fixes pages through the client and reports changes', async () => {
    const pages = [{ id: 1, slug: 'home', title: 'Home', content: pageContent }];
    const client = {
      async listPages() {
        return pages;
      },
      async updatePage(id: number, content: string) {
        const page = pages.find((item) => item.id === id);
        if (!page) throw new Error('missing page');
        page.content = content;
        return page;
      },
    };

    const result = await applyFixesToWordPress(client);

    expect(result.pagesChecked).toBe(1);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].applied).toContain('image-alt');
    expect(pages[0].content).toContain('alt');
  });

  it('does not update clean pages', async () => {
    let updates = 0;
    const client = {
      async listPages() {
        return [
          {
            id: 2,
            slug: 'clean',
            title: 'Clean',
            content:
              '<html lang="en"><head><title>Clean</title></head><body><a href="#main">Skip to main content</a><main id="main"></main></body></html>',
          },
        ];
      },
      async updatePage() {
        updates += 1;
        throw new Error('should not update');
      },
    };

    const result = await applyFixesToWordPress(client);
    expect(result.changes).toEqual([]);
    expect(updates).toBe(0);
  });
});

describe('createWordPressClient', () => {
  it('lists and updates pages using the REST API with Basic auth', async () => {
    const calls: { url: string; method: string; auth: string | null; body: string | null }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        auth: headers.authorization ?? null,
        body: typeof init?.body === 'string' ? init.body : null,
      });

      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 1,
              slug: 'home',
              title: { raw: 'Home' },
              content: { raw: pageContent },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          id: 1,
          slug: 'home',
          title: { rendered: 'Home' },
          content: { rendered: 'ok' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const client = createWordPressClient(
      { baseUrl: 'https://wp.example.com/', username: 'admin', applicationPassword: 'app-pass' },
      fetchImpl,
    );

    const pages = await client.listPages();
    expect(pages).toEqual([
      { id: 1, slug: 'home', title: 'Home', content: pageContent },
    ]);
    expect(calls[0].url).toContain('https://wp.example.com/wp-json/wp/v2/pages');
    expect(calls[0].auth).toMatch(/^Basic /);

    await client.updatePage(1, '<html></html>');
    expect(calls[1].method).toBe('POST');
    expect(calls[1].url).toContain('/wp-json/wp/v2/pages/1');
    expect(calls[1].body).toContain('<html></html>');
  });
});
