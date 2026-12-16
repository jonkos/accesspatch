import type { Rule } from '../types.js';

const ID = 'document-title';

export const documentTitle: Rule = {
  id: ID,
  wcag: '2.4.2',
  severity: 'serious',
  description: 'The page must have a non-empty <title>.',
  fixable: false,
  run(root) {
    const title = root.querySelector('title');
    const text = title?.textContent?.trim() ?? '';
    if (title && text) return [];
    return [
      {
        ruleId: ID,
        wcag: '2.4.2',
        severity: 'serious',
        message: title ? 'The <title> element is empty.' : 'The page has no <title> element.',
        target: 'title',
        html: title?.outerHTML.slice(0, 160),
        fixable: false,
      },
    ];
  },
};
