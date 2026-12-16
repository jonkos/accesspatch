import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'image-alt';

export const imageAlt: Rule = {
  id: ID,
  wcag: '1.1.1',
  severity: 'critical',
  description: 'Every <img> must have an alt attribute (empty for decorative images).',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('img')
      .filter((img) => img.getAttribute('alt') === undefined)
      .map((img) => ({
        ruleId: ID,
        wcag: '1.1.1',
        severity: 'critical' as const,
        message: 'Image is missing an alt attribute.',
        target: describeTarget(img),
        html: img.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
