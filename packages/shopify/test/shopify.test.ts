import { describe, it, expect } from 'vitest';
import { applyFixesToShopify, createShopifyClient } from '../src/index.js';

describe('applyFixesToShopify', () => {
  it('fixes pages through the client and reports changes', async () => {
    const pages = [
      { id: 1, handle: 'home', title: 'Home', bodyHtml: '<main><img src="a.png"></main>' },
    ];
    const client = {
      async listPages() {
        return pages;
      },
      async updatePage(id: number, bodyHtml: string) {
        const page = pages.find((item) => item.id === id);
        if (!page) throw new Error('missing page');
        page.bodyHtml = bodyHtml;
        return page;
      },
    };

    const result = await applyFixesToShopify(client);

    expect(result.pagesChecked).toBe(1);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].applied).toEqual(['image-alt']);
    expect(pages[0].bodyHtml).toContain('alt');
  });

  it('does not update clean pages', async () => {
    let updates = 0;
    const client = {
      async listPages() {
        return [
          { id: 2, handle: 'clean', title: 'Clean', bodyHtml: '<main><p>ok</p></main>' },
        ];
      },
      async updatePage() {
        updates += 1;
        throw new Error('should not update');
      },
    };

    const result = await applyFixesToShopify(client);
    expect(result.changes).toEqual([]);
    expect(updates).toBe(0);
  });
});

describe('createShopifyClient', () => {
  it('lists and updates pages through the Admin REST API', async () => {
    const calls: { url: string; method: string; token: string | null; body: string | null }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        token: headers['x-shopify-access-token'] ?? null,
        body: typeof init?.body === 'string' ? init.body : null,
      });

      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(
          JSON.stringify({
            pages: [
              { id: 1, handle: 'home', title: 'Home', body_html: '<main><img src="a.png"></main>' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          page: { id: 1, handle: 'home', title: 'Home', body_html: '<main></main>' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const client = createShopifyClient(
      { storeDomain: 'acme.myshopify.com', adminAccessToken: 'shpat_test' },
      fetchImpl,
    );

    const pages = await client.listPages();
    expect(pages).toEqual([
      { id: 1, handle: 'home', title: 'Home', bodyHtml: '<main><img src="a.png"></main>' },
    ]);
    expect(calls[0].url).toBe('https://acme.myshopify.com/admin/api/2024-10/pages.json?limit=250');
    expect(calls[0].token).toBe('shpat_test');

    await client.updatePage(1, '<main></main>');
    expect(calls[1].method).toBe('PUT');
    expect(calls[1].url).toContain('/admin/api/2024-10/pages/1.json');
    expect(calls[1].body).toContain('<main></main>');
  });
});
