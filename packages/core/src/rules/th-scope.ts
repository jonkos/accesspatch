import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'th-scope';

export const thScope: Rule = {
  id: ID,
  wcag: '1.3.1',
  severity: 'moderate',
  description: 'Table header cells should declare a scope.',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('th')
      .filter((cell) => !cell.getAttribute('scope')?.trim())
      .map((cell) => ({
        ruleId: ID,
        wcag: '1.3.1',
        severity: 'moderate' as const,
        message: 'Table header cell has no scope attribute.',
        target: describeTarget(cell),
        html: cell.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
