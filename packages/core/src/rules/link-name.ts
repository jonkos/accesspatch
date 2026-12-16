import type { Rule } from '../types.js';
import { accessibleName, describeTarget } from '../aria.js';

const ID = 'link-name';

export const linkName: Rule = {
  id: ID,
  wcag: '2.4.4',
  severity: 'serious',
  description: 'Every link must have an accessible name.',
  fixable: false,
  run(root) {
    return root
      .querySelectorAll('a[href]')
      .filter((a) => !accessibleName(a, root))
      .map((a) => ({
        ruleId: ID,
        wcag: '2.4.4',
        severity: 'serious' as const,
        message: 'Link has no accessible name.',
        target: describeTarget(a),
        html: a.outerHTML.slice(0, 160),
        fixable: false,
      }));
  },
};
