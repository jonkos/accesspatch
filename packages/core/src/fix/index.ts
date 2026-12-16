import type { FixContext, FixResult, Fixer } from '../types.js';
import { imageAltFixer } from './image-alt.js';
import { htmlLangFixer } from './html-lang.js';
import { documentTitleFixer } from './document-title.js';

export { fixImageAlt } from './image-alt.js';
export { fixHtmlLang } from './html-lang.js';
export { fixDocumentTitle } from './document-title.js';

export const fixers: Fixer[] = [imageAltFixer, htmlLangFixer, documentTitleFixer];

export interface FixerInfo {
  id: string;
  confidence: string;
}

/** Rule ids and confidence for every fixer, for dashboards and reports. */
export function fixerCatalog(): FixerInfo[] {
  return fixers.map((fixer) => ({ id: fixer.id, confidence: fixer.confidence }));
}

/**
 * Applies every available fixer in sequence. Returns the new HTML and the list
 * of applied rule ids. HTML is only rewritten when something changed.
 */
export function fixHtml(html: string, context: FixContext = {}): FixResult {
  let current = html;
  const applied: string[] = [];

  for (const fixer of fixers) {
    const result = fixer.fix(current, context);
    if (result.applied.length > 0) {
      current = result.html;
      applied.push(...result.applied);
    }
  }

  return { html: current, applied };
}
