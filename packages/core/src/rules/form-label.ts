import type { Rule } from '../types.js';
import { describeTarget, hasAssociatedLabel, NON_TEXT_INPUT_TYPES } from '../aria.js';

const ID = 'form-label';

export const formLabel: Rule = {
  id: ID,
  wcag: '3.3.2',
  severity: 'serious',
  description: 'Every form control must have an associated label or accessible name.',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('input, select, textarea')
      .filter((el) => {
        if (el.rawTagName === 'input') {
          const type = el.getAttribute('type')?.toLowerCase();
          if (type && NON_TEXT_INPUT_TYPES.has(type)) return false;
        }
        return !hasAssociatedLabel(el, root);
      })
      .map((el) => ({
        ruleId: ID,
        wcag: '3.3.2',
        severity: 'serious' as const,
        message: 'Form control has no label.',
        target: describeTarget(el),
        html: el.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
