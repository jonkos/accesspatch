import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'positive-tabindex';

export const positiveTabindex: Rule = {
  id: ID,
  wcag: '2.4.3',
  severity: 'serious',
  description: 'Positive tabindex values disrupt the natural focus order.',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('[tabindex]')
      .filter((el) => {
        const value = Number(el.getAttribute('tabindex'));
        return Number.isFinite(value) && value > 0;
      })
      .map((el) => ({
        ruleId: ID,
        wcag: '2.4.3',
        severity: 'serious' as const,
        message: `Element has a positive tabindex (${el.getAttribute('tabindex')}).`,
        target: describeTarget(el),
        html: el.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
