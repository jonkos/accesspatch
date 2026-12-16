import { parse } from 'node-html-parser';
import { rules } from './rules/index.js';
import type { Issue } from './types.js';

export * from './types.js';
export { rules } from './rules/index.js';
export { extractLinks } from './links.js';
export {
  fixHtml,
  fixImageAlt,
  fixHtmlLang,
  fixDocumentTitle,
  fixIframeTitle,
  fixFormLabel,
  fixTableHeaderScope,
  fixSkipLink,
  fixPositiveTabindex,
  fixMetaViewport,
  fixInputImageAlt,
  fixAriaHiddenFocus,
  fixers,
  fixerCatalog,
} from './fix/index.js';
export type { FixerInfo } from './fix/index.js';

export function scanHtml(html: string): Issue[] {
  const root = parse(html);
  return rules.flatMap((rule) => rule.run(root));
}
