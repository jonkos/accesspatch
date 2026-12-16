import type { FixContext, FixResult, Fixer } from '../types.js';
import { imageAltFixer } from './image-alt.js';
import { htmlLangFixer } from './html-lang.js';
import { documentTitleFixer } from './document-title.js';
import { iframeTitleFixer } from './iframe-title.js';
import { formLabelFixer } from './form-label.js';
import { thScopeFixer } from './th-scope.js';
import { skipLinkFixer } from './skip-link.js';
import { positiveTabindexFixer } from './positive-tabindex.js';
import { metaViewportFixer } from './meta-viewport.js';
import { inputImageAltFixer } from './input-image-alt.js';
import { ariaHiddenFocusFixer } from './aria-hidden-focus.js';

export { fixImageAlt } from './image-alt.js';
export { fixHtmlLang } from './html-lang.js';
export { fixDocumentTitle } from './document-title.js';
export { fixIframeTitle } from './iframe-title.js';
export { fixFormLabel } from './form-label.js';
export { fixTableHeaderScope } from './th-scope.js';
export { fixSkipLink } from './skip-link.js';
export { fixPositiveTabindex } from './positive-tabindex.js';
export { fixMetaViewport } from './meta-viewport.js';
export { fixInputImageAlt } from './input-image-alt.js';
export { fixAriaHiddenFocus } from './aria-hidden-focus.js';

export const fixers: Fixer[] = [
  imageAltFixer,
  htmlLangFixer,
  documentTitleFixer,
  iframeTitleFixer,
  formLabelFixer,
  thScopeFixer,
  skipLinkFixer,
  positiveTabindexFixer,
  metaViewportFixer,
  inputImageAltFixer,
  ariaHiddenFocusFixer,
];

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
