import type { Rule } from '../types.js';

const ID = 'skip-link';

export const skipLink: Rule = {
  id: ID,
  wcag: '2.4.1',
  severity: 'moderate',
  description: 'The page should provide a skip link to the main content.',
  fixable: true,
  run(root) {
    // Only meaningful when the page has a <main> landmark to skip to.
    if (!root.querySelector('main')) return [];

    const hasSkip = root.querySelectorAll('a[href^="#"]').some((link) => {
      const href = link.getAttribute('href') ?? '';
      return href.length > 1 && /skip/i.test(link.textContent ?? '');
    });
    if (hasSkip) return [];

    return [
      {
        ruleId: ID,
        wcag: '2.4.1',
        severity: 'moderate',
        message: 'Page has no skip link to main content.',
        target: 'body',
        fixable: true,
      },
    ];
  },
};
