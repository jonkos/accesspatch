import { parse } from 'node-html-parser';

/** Extracts absolute http(s) links from anchors, resolved against baseUrl when given. */
export function extractLinks(html: string, baseUrl?: string): string[] {
  const root = parse(html);
  const links = new Set<string>();
  for (const anchor of root.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href')?.trim();
    if (!href || href.startsWith('#')) continue;
    if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) continue;
    try {
      const url = new URL(href, baseUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      url.hash = '';
      links.add(url.toString());
    } catch {
      // Ignore malformed links.
    }
  }
  return [...links];
}
