import { parse } from 'node-html-parser';
import { rules } from './rules/index.js';
import type { Issue } from './types.js';

export * from './types.js';
export { rules } from './rules/index.js';
export { fixImageAlt } from './fix/index.js';

export function scanHtml(html: string): Issue[] {
  const root = parse(html);
  return rules.flatMap((rule) => rule.run(root));
}
