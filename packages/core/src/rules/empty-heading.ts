import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'empty-heading';

export const emptyHeading: Rule = {
  id: ID,
  wcag: '1.3.1',
  severity: 'moderate',
  description: 'Headings should contain text.',
  fixable: false,
  run(root) {
    return root
      .querySelectorAll('h1, h2, h3, h4, h5, h6')
      .filter((heading) => !(heading.textContent ?? '').trim())
      .map((heading) => ({
        ruleId: ID,
        wcag: '1.3.1',
        severity: 'moderate' as const,
        message: `Empty ${heading.rawTagName} heading.`,
        target: describeTarget(heading),
        html: heading.outerHTML.slice(0, 160),
        fixable: false,
      }));
  },
};
