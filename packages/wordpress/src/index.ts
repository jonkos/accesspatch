import { fixHtml } from '@accesspatch/core';
import type { FixContext } from '@accesspatch/core';

export interface WordPressConfig {
  baseUrl: string;
  username: string;
  applicationPassword: string;
}

export interface WordPressPage {
  id: number;
  slug: string;
  title: string;
  content: string;
}

export interface WordPressClient {
  listPages(): Promise<WordPressPage[]>;
  updatePage(id: number, content: string): Promise<WordPressPage>;
}

export interface WordPressChange {
  pageId: number;
  slug: string;
  title: string;
  applied: string[];
}

export interface ApplyFixesResult {
  changes: WordPressChange[];
  pagesChecked: number;
}

interface WpPageRow {
  id: number;
  slug?: string;
  title?: { rendered?: string; raw?: string } | string;
  content?: { rendered?: string; raw?: string } | string;
}

function field(value: { rendered?: string; raw?: string } | string | undefined): string {
  if (typeof value === 'string') return value;
  return value?.raw ?? value?.rendered ?? '';
}

function mapPage(row: WpPageRow): WordPressPage {
  return {
    id: row.id,
    slug: row.slug ?? String(row.id),
    title: field(row.title),
    content: field(row.content),
  };
}

/**
 * Minimal WordPress REST client. Uses an Application Password (Basic auth) and
 * the edit context so it can read and update page content.
 */
export function createWordPressClient(
  config: WordPressConfig,
  fetchImpl: typeof fetch = fetch,
): WordPressClient {
  const baseUrl = config.baseUrl.replace(/\/$/, '');
  const auth =
    'Basic ' + Buffer.from(`${config.username}:${config.applicationPassword}`).toString('base64');

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: auth,
        'content-type': 'application/json',
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`WordPress request failed (${res.status}) ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  return {
    async listPages() {
      const rows = await request<WpPageRow[]>(
        '/wp-json/wp/v2/pages?per_page=100&context=edit&_fields=id,slug,title,content',
      );
      return rows.map(mapPage);
    },

    async updatePage(id, content) {
      const row = await request<WpPageRow>(`/wp-json/wp/v2/pages/${id}`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      return mapPage(row);
    },
  };
}

/** Applies AccessPatch fixers to every WordPress page and updates the changed pages. */
export async function applyFixesToWordPress(
  client: WordPressClient,
  context: FixContext = {},
): Promise<ApplyFixesResult> {
  const pages = await client.listPages();
  const changes: WordPressChange[] = [];

  for (const page of pages) {
    const result = fixHtml(page.content, context);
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
