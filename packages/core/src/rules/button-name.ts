import type { Rule } from '../types.js';
import { accessibleName, describeTarget } from '../aria.js';

const ID = 'button-name';

export const buttonName: Rule = {
  id: ID,
  wcag: '4.1.2',
  severity: 'critical',
  description: 'Every button must have an accessible name.',
  fixable: false,
  run(root) {
    return root
      .querySelectorAll('button')
      .filter((b) => !accessibleName(b, root))
      .map((b) => ({
        ruleId: ID,
        wcag: '4.1.2',
        severity: 'critical' as const,
        message: 'Button has no accessible name.',
        target: describeTarget(b),
        html: b.outerHTML.slice(0, 160),
        fixable: false,
      }));
  },
};
