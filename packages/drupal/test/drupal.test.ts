import { describe, it, expect } from 'vitest';
import { applyFixesToDrupal, createDrupalClient } from '../src/index.js';

describe('Drupal JSON:API integration', () => {
  it('lists node pages and patches changed bodies while keeping the format', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const href = String(url);
      calls.push({ url: href, init: init ?? {} });
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as {
          data: { type: string; id: string; attributes: { body: { value: string; format: string } } };
        };
        return new Response(
          JSON.stringify({
            data: {
              id: 'n1',
              type: 'node--page',
              attributes: {
                title: 'Home',
                body: {
                  value: body.data.attributes.body.value,
                  format: body.data.attributes.body.format,
                },
                path: { alias: '/home' },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'n1',
              type: 'node--page',
              attributes: {
                title: 'Home',
                body: { value: '<main><img src="a.png"></main>', format: 'full_html' },
                path: { alias: '/home' },
              },
            },
            {
              id: 'n2',
              type: 'node--page',
              attributes: {
                title: 'About',
                body: { value: '<main><img src="b.png" alt="Team"></main>', format: 'full_html' },
                path: { alias: '/about' },
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const client = createDrupalClient(
      {
        baseUrl: 'https://cms.example.com/',
        username: 'api',
        password: 'secret',
      },
      fetchImpl,
    );
    const result = await applyFixesToDrupal(client);
    expect(result.pagesChecked).toBe(2);
    expect(result.changes).toEqual([
      expect.objectContaining({ pageId: 'n1', slug: '/home', applied: ['image-alt'] }),
    ]);
    expect(calls[0].url).toBe(
      'https://cms.example.com/jsonapi/node/page?filter[status]=1&page[limit]=50',
    );
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Basic ' + Buffer.from('api:secret').toString('base64'));
    expect(headers.accept).toBe('application/vnd.api+json');
    expect(calls[1].url).toBe('https://cms.example.com/jsonapi/node/page/n1');
    expect(calls[1].init.method).toBe('PATCH');
    const body = JSON.parse(String(calls[1].init.body)) as {
      data: { type: string; id: string; attributes: { body: { value: string; format: string } } };
    };
    expect(body.data.type).toBe('node--page');
    expect(body.data.attributes.body.format).toBe('full_html');
    expect(body.data.attributes.body.value).toContain('alt');
  });

  it('supports bearer tokens and surfaces API errors', async () => {
    let auth = '';
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      auth = (init?.headers as Record<string, string>).authorization;
      return new Response('forbidden', { status: 403 });
    }) as unknown as typeof fetch;
    const client = createDrupalClient(
      { baseUrl: 'https://cms.example.com', accessToken: 'token-123' },
      fetchImpl,
    );
    await expect(client.listPages()).rejects.toThrow(/Drupal request failed \(403\)/);
    expect(auth).toBe('Bearer token-123');
  });
});
