import { createHmac } from 'node:crypto';
import { fixHtml } from '@accesspatch/core';
import type { FixContext } from '@accesspatch/core';

export interface GhostConfig {
  /** Public site URL, e.g. https://blog.example.com */
  adminUrl: string;
  /** Ghost Admin API key in id:secret format */
  adminApiKey: string;
}

export interface GhostPage {
  id: string;
  slug: string;
  title: string;
  html: string;
  updatedAt: string;
}

export interface GhostClient {
  listPages(): Promise<GhostPage[]>;
  updatePage(id: string, html: string): Promise<GhostPage>;
}

export interface GhostChange {
  pageId: string;
  slug: string;
  title: string;
  applied: string[];
}

export interface ApplyFixesResult {
  changes: GhostChange[];
  pagesChecked: number;
}

interface GhostPageRow {
  id?: string;
  slug?: string;
  title?: string;
  html?: string;
  updated_at?: string;
}

function base64url(value: string): string {
  return Buffer.from(value).toString('base64url');
}

/** Builds a short-lived HS256 Admin API JWT from an id:secret Ghost key. */
export function ghostToken(apiKey: string, now = Math.floor(Date.now() / 1000)): string {
  const [id, secret] = apiKey.split(':');
  if (!id || !secret) {
    throw new Error('Invalid Ghost Admin API key (expected id:secret)');
  }
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: id }));
  const payload = base64url(
    JSON.stringify({ iat: now, exp: now + 300, aud: '/admin/' }),
  );
  const signature = createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

function mapPage(row: GhostPageRow): GhostPage {
  return {
    id: row.id ?? '',
    slug: row.slug ?? row.id ?? '',
    title: row.title ?? '',
    html: row.html ?? '',
    updatedAt: row.updated_at ?? '',
  };
}

/** Minimal Ghost Admin API client for pages. */
export function createGhostClient(
  config: GhostConfig,
  fetchImpl: typeof fetch = fetch,
): GhostClient {
  const base = `${config.adminUrl.replace(/\/+$/, '')}/ghost/api/admin`;
  const cachedUpdatedAt = new Map<string, string>();
  const cachedFormat = new Map<string, GhostPage>();

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        authorization: `Ghost ${ghostToken(config.adminApiKey)}`,
        'content-type': 'application/json',
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Ghost request failed (${res.status}) ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  return {
    async listPages() {
      const data = await request<{ pages?: GhostPageRow[] }>(
        '/pages/?limit=all&formats=html',
      );
      const pages = (data.pages ?? []).map(mapPage);
      for (const page of pages) {
        cachedUpdatedAt.set(page.id, page.updatedAt);
        cachedFormat.set(page.id, page);
      }
      return pages;
    },

    async updatePage(id, html) {
      let updatedAt = cachedUpdatedAt.get(id);
      if (!updatedAt) {
        const data = await request<{ pages?: GhostPageRow[] }>(`/pages/${id}/`, {
          method: 'GET',
        });
        const current = data.pages?.[0];
        if (!current) throw new Error(`Ghost page ${id} not found`);
        updatedAt = current.updated_at ?? '';
        cachedFormat.set(id, mapPage(current));
      }
      const data = await request<{ pages?: GhostPageRow[] }>(`/pages/${id}/`, {
        method: 'PUT',
        body: JSON.stringify({ pages: [{ html, updated_at: updatedAt }] }),
      });
      const row = data.pages?.[0];
      const page = row
        ? mapPage(row)
        : { ...(cachedFormat.get(id) as GhostPage), html };
      cachedUpdatedAt.set(page.id, page.updatedAt);
      cachedFormat.set(page.id, page);
      return page;
    },
  };
}

/** Applies AccessPatch fixers to every Ghost page and updates the changed pages. */
export async function applyFixesToGhost(
  client: GhostClient,
  context: FixContext = {},
): Promise<ApplyFixesResult> {
  const pages = await client.listPages();
  const changes: GhostChange[] = [];

  for (const page of pages) {
    const result = fixHtml(page.html, context);
    if (result.applied.length === 0) continue;
    await client.updatePage(page.id, result.html);
    changes.push({
      pageId: page.id,
      slug: page.slug,
      title: page.title,
      applied: result.applied,
    });
  }

  return { changes, pagesChecked: pages.length };
}
