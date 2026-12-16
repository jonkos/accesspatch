import type { Rule } from '../types.js';

const ID = 'html-has-lang';

export const htmlHasLang: Rule = {
  id: ID,
  wcag: '3.1.1',
  severity: 'serious',
  description: 'The <html> element must have a non-empty lang attribute.',
  fixable: false,
  run(root) {
    const html = root.querySelector('html');
    if (!html) return [];
    if (html.getAttribute('lang')?.trim()) return [];
    return [
      {
        ruleId: ID,
        wcag: '3.1.1',
        severity: 'serious',
        message: 'The <html> element is missing a lang attribute.',
        target: 'html',
        html: html.outerHTML.slice(0, 160),
        fixable: false,
      },
    ];
  },
};
