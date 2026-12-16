import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'input-image-alt';

export const inputImageAlt: Rule = {
  id: ID,
  wcag: '1.1.1',
  severity: 'critical',
  description: 'Every <input type="image"> must have an alt attribute.',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('input')
      .filter((el) => el.getAttribute('type')?.toLowerCase() === 'image')
      .filter((el) => {
        if (el.getAttribute('alt')?.trim()) return false;
        if (el.getAttribute('aria-label')?.trim()) return false;
        return true;
      })
      .map((el) => ({
        ruleId: ID,
        wcag: '1.1.1',
        severity: 'critical' as const,
        message: 'Image input is missing an alt attribute.',
        target: describeTarget(el),
        html: el.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
