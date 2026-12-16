import { fixHtml } from '@accesspatch/core';
import type { FixContext } from '@accesspatch/core';

export interface DrupalConfig {
  /** Drupal site URL, e.g. https://cms.example.com */
  baseUrl: string;
  /** Basic auth credentials (optional when accessToken is set) */
  username?: string;
  password?: string;
  /** Bearer token alternative to Basic auth */
  accessToken?: string;
  /** JSON:API node type, default "page" */
  nodeType?: string;
}

export interface DrupalPage {
  id: string;
  slug: string;
  title: string;
  bodyHtml: string;
  format: string;
}

export interface DrupalClient {
  listPages(): Promise<DrupalPage[]>;
  updatePage(id: string, bodyHtml: string): Promise<DrupalPage>;
}

export interface DrupalChange {
  pageId: string;
  slug: string;
  title: string;
  applied: string[];
}

export interface ApplyFixesResult {
  changes: DrupalChange[];
  pagesChecked: number;
}

interface DrupalNode {
  id?: string;
  type?: string;
  attributes?: {
    title?: string;
    body?: { value?: string; format?: string; processed?: string };
    path?: { alias?: string | null };
  };
}

function mapNode(node: DrupalNode, fallbackType: string): DrupalPage {
  const body = node.attributes?.body;
  return {
    id: node.id ?? '',
    slug: node.attributes?.path?.alias ?? node.id ?? '',
    title: node.attributes?.title ?? '',
    bodyHtml: body?.value ?? '',
    format: body?.format ?? 'basic_html',
  };
}

/** Minimal Drupal JSON:API client for node pages. */
export function createDrupalClient(
  config: DrupalConfig,
  fetchImpl: typeof fetch = fetch,
): DrupalClient {
  const base = config.baseUrl.replace(/\/+$/, '');
  const nodeType = config.nodeType ?? 'page';
  const resource = `node--${nodeType}`;
  const endpoint = `/jsonapi/node/${nodeType}`;
  const cached = new Map<string, DrupalPage>();

  function authHeader(): string {
    if (config.accessToken) return `Bearer ${config.accessToken}`;
    if (config.username && config.password) {
      return 'Basic ' + Buffer.from(`${config.username}:${config.password}`).toString('base64');
    }
    throw new Error('Drupal requires DRUPAL_ACCESS_TOKEN or DRUPAL_USERNAME + DRUPAL_PASSWORD');
  }

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        authorization: authHeader(),
        accept: 'application/vnd.api+json',
        'content-type': 'application/vnd.api+json',
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Drupal request failed (${res.status}) ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  return {
    async listPages() {
      const data = await request<{ data?: DrupalNode[] }>(
        `${endpoint}?filter[status]=1&page[limit]=50`,
      );
      return (data.data ?? []).map((node) => {
        const page = mapNode(node, nodeType);
        cached.set(page.id, page);
        return page;
      });
    },

    async updatePage(id, bodyHtml) {
      const current = cached.get(id);
      const format = current?.format ?? 'basic_html';
      const data = await request<{ data?: DrupalNode }>(`${endpoint}/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          data: {
            type: resource,
            id,
            attributes: {
              body: { value: bodyHtml, format },
            },
          },
        }),
      });
      const page = data.data
        ? mapNode(data.data, nodeType)
        : { ...(current as DrupalPage), bodyHtml };
      cached.set(page.id, page);
      return page;
    },
  };
}

/** Applies AccessPatch fixers to every Drupal node page and updates the changed pages. */
export async function applyFixesToDrupal(
  client: DrupalClient,
  context: FixContext = {},
): Promise<ApplyFixesResult> {
  const pages = await client.listPages();
  const changes: DrupalChange[] = [];

  for (const page of pages) {
    const result = fixHtml(page.bodyHtml, context);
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
