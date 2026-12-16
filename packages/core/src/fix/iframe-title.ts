import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

/** Adds a title attribute to every <iframe> that has none. */
export function fixIframeTitle(html: string, title?: string): FixResult {
  const root = parse(html);
  const value = title?.trim() || 'Embedded content';
  const applied: string[] = [];

  for (const frame of root.querySelectorAll('iframe')) {
    if (frame.getAttribute('title')?.trim()) continue;
    frame.setAttribute('title', value);
    applied.push('iframe-title');
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const iframeTitleFixer: Fixer = {
  id: 'iframe-title',
  confidence: 'low',
  fix: (html, context) => fixIframeTitle(html, context.iframeTitle),
};
