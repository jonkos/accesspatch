import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

/** Sets the lang attribute on <html> when it is missing. Requires an explicit language. */
export function fixHtmlLang(html: string, lang: string): FixResult {
  const value = lang.trim();
  if (!value) return { html, applied: [] };

  const root = parse(html);
  const rootEl = root.querySelector('html');
  if (!rootEl) return { html, applied: [] };
  if (rootEl.getAttribute('lang')?.trim()) return { html, applied: [] };

  rootEl.setAttribute('lang', value);
  return { html: root.toString(), applied: ['html-has-lang'] };
}

export const htmlLangFixer: Fixer = {
  id: 'html-has-lang',
  confidence: 'high',
  fix: (html, context) =>
    context.lang ? fixHtmlLang(html, context.lang) : { html, applied: [] },
};
