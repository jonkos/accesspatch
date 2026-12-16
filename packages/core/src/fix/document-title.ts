import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Adds or fills the <title> element. Uses the explicit title when given,
 * otherwise the text of the first <h1>. Does nothing when neither exists.
 */
export function fixDocumentTitle(html: string, title?: string): FixResult {
  const root = parse(html);
  const existing = root.querySelector('title');
  if (existing && existing.textContent?.trim()) return { html, applied: [] };

  const heading = root.querySelector('h1')?.textContent?.trim();
  const value = (title?.trim() || heading || '').trim();
  if (!value) return { html, applied: [] };

  const head = root.querySelector('head');
  if (!head) return { html, applied: [] };

  if (existing) {
    existing.textContent = value;
  } else {
    head.appendChild(parse(`<title>${escapeHtml(value)}</title>`));
  }

  return { html: root.toString(), applied: ['document-title'] };
}

export const documentTitleFixer: Fixer = {
  id: 'document-title',
  confidence: 'medium',
  fix: (html, context) => fixDocumentTitle(html, context.title),
};
