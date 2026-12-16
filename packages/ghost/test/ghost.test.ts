import { describe, it, expect } from 'vitest';
import { applyFixesToGhost, createGhostClient, ghostToken } from '../src/index.js';

describe('Ghost Admin API integration', () => {
  it('builds a valid admin JWT', () => {
    const token = ghostToken('0123456789abcdef01234567:00112233445566778899aabbccddeeff', 1000);
    const [headerPart, payloadPart, signature] = token.split('.');
    expect(JSON.parse(Buffer.from(headerPart, 'base64url').toString())).toEqual({
      alg: 'HS256',
      typ: 'JWT',
      kid: '0123456789abcdef01234567',
    });
    expect(JSON.parse(Buffer.from(payloadPart, 'base64url').toString())).toEqual({
      iat: 1000,
      exp: 1300,
      aud: '/admin/',
    });
    expect(signature).toBeTruthy();
  });

  it('lists pages and updates changed pages with updated_at', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const href = String(url);
      calls.push({ url: href, init: init ?? {} });
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as {
          pages: { html: string; updated_at: string }[];
        };
        return new Response(
          JSON.stringify({
            pages: [
              {
                id: 'p1',
                slug: 'home',
                title: 'Home',
                html: body.pages[0].html,
                updated_at: '2026-01-02T00:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          pages: [
            {
              id: 'p1',
              slug: 'home',
              title: 'Home',
              html: '<main><img src="a.png"></main>',
              updated_at: '2026-01-01T00:00:00.000Z',
            },
            {
              id: 'p2',
              slug: 'about',
              title: 'About',
              html: '<main><img src="b.png" alt="Team"></main>',
              updated_at: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const client = createGhostClient(
      {
        adminUrl: 'https://blog.example.com/',
        adminApiKey: '0023456789abcdef01234567:00112233445566778899aabbccddeeff',
      },
      fetchImpl,
    );
    const result = await applyFixesToGhost(client);
    expect(result.pagesChecked).toBe(2);
    expect(result.changes).toEqual([
      expect.objectContaining({ pageId: 'p1', slug: 'home', applied: ['image-alt'] }),
    ]);
    expect(calls[0].url).toBe('https://blog.example.com/ghost/api/admin/pages/?limit=all&formats=html');
    expect((calls[0].init.headers as Record<string, string>).authorization).toMatch(/^Ghost /);
    expect(calls[1].url).toBe('https://blog.example.com/ghost/api/admin/pages/p1/');
    expect(calls[1].init.method).toBe('PUT');
    const body = JSON.parse(String(calls[1].init.body)) as {
      pages: { html: string; updated_at: string }[];
    };
    expect(body.pages[0].updated_at).toBe('2026-01-01T00:00:00.000Z');
    expect(body.pages[0].html).toContain('alt');
  });

  it('surfaces Ghost API errors', async () => {
    const fetchImpl = (async () =>
      new Response('unauthorized', { status: 401 })) as unknown as typeof fetch;
    const client = createGhostClient(
      {
        adminUrl: 'https://blog.example.com',
        adminApiKey: '0023456789abcdef01234567:00112233445566778899aabbccddeeff',
      },
      fetchImpl,
    );
    await expect(client.listPages()).rejects.toThrow(/Ghost request failed \(401\)/);
  });
});
