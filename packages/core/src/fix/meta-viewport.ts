import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';
import { viewportBlocksZoom } from '../rules/meta-viewport.js';

/** Removes user-scalable and maximum-scale directives from viewport meta tags. */
export function fixMetaViewport(html: string): FixResult {
  const root = parse(html);
  const applied: string[] = [];

  for (const meta of root.querySelectorAll('meta')) {
    if (meta.getAttribute('name')?.toLowerCase() !== 'viewport') continue;
    const content = meta.getAttribute('content') ?? '';
    if (!viewportBlocksZoom(content)) continue;
    const cleaned = content
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part && !/^(user-scalable|maximum-scale)\s*=/i.test(part))
      .join(', ');
    meta.setAttribute('content', cleaned || 'width=device-width, initial-scale=1');
    applied.push('meta-viewport');
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const metaViewportFixer: Fixer = {
  id: 'meta-viewport',
  confidence: 'high',
  fix: (html) => fixMetaViewport(html),
};
