import { fixHtml } from '@accesspatch/core';
import type { FixContext } from '@accesspatch/core';

export interface ShopifyConfig {
  /** Store domain, e.g. my-store.myshopify.com */
  storeDomain: string;
  adminAccessToken: string;
  apiVersion?: string;
}

export interface ShopifyPage {
  id: number;
  handle: string;
  title: string;
  bodyHtml: string;
}

export interface ShopifyClient {
  listPages(): Promise<ShopifyPage[]>;
  updatePage(id: number, bodyHtml: string): Promise<ShopifyPage>;
}

export interface ShopifyChange {
  pageId: number;
  handle: string;
  title: string;
  applied: string[];
}

export interface ApplyFixesResult {
  changes: ShopifyChange[];
  pagesChecked: number;
}

interface ShopifyPageRow {
  id: number;
  handle?: string;
  title?: string;
  body_html?: string;
}

function mapPage(row: ShopifyPageRow): ShopifyPage {
  return {
    id: row.id,
    handle: row.handle ?? String(row.id),
    title: row.title ?? '',
    bodyHtml: row.body_html ?? '',
  };
}

/** Minimal Shopify Admin REST client for Online Store pages. */
export function createShopifyClient(
  config: ShopifyConfig,
  fetchImpl: typeof fetch = fetch,
): ShopifyClient {
  const domain = config.storeDomain.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const version = config.apiVersion ?? '2024-10';
  const base = `https://${domain}/admin/api/${version}`;
  const headers = {
    'x-shopify-access-token': config.adminAccessToken,
    'content-type': 'application/json',
  };

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        ...headers,
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Shopify request failed (${res.status}) ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  return {
    async listPages() {
      const data = await request<{ pages: ShopifyPageRow[] }>('/pages.json?limit=250');
      return (data.pages ?? []).map(mapPage);
    },

    async updatePage(id, bodyHtml) {
      const data = await request<{ page: ShopifyPageRow }>(`/pages/${id}.json`, {
        method: 'PUT',
        body: JSON.stringify({ page: { id, body_html: bodyHtml } }),
      });
      return mapPage(data.page);
    },
  };
}

/** Applies AccessPatch fixers to every Shopify page and updates the changed pages. */
export async function applyFixesToShopify(
  client: ShopifyClient,
  context: FixContext = {},
): Promise<ApplyFixesResult> {
  const pages = await client.listPages();
  const changes: ShopifyChange[] = [];

  for (const page of pages) {
    const result = fixHtml(page.bodyHtml, context);
    if (result.applied.length === 0) continue;
    await client.updatePage(page.id, result.html);
    changes.push({
      pageId: page.id,
      handle: page.handle,
      title: page.title,
      applied: result.applied,
    });
  }

  return { changes, pagesChecked: pages.length };
}
