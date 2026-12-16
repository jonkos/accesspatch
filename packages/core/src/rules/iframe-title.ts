import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'iframe-title';

export const iframeTitle: Rule = {
  id: ID,
  wcag: '4.1.2',
  severity: 'serious',
  description: 'Every <iframe> must have a title attribute.',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('iframe')
      .filter((frame) => !frame.getAttribute('title')?.trim())
      .map((frame) => ({
        ruleId: ID,
        wcag: '4.1.2',
        severity: 'serious' as const,
        message: 'Iframe has no title attribute.',
        target: describeTarget(frame),
        html: frame.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
