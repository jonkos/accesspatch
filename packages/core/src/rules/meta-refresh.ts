import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'meta-refresh';

export const metaRefresh: Rule = {
  id: ID,
  wcag: '2.2.1',
  severity: 'serious',
  description: 'Pages should not reload or redirect automatically with meta refresh.',
  fixable: false,
  run(root) {
    return root
      .querySelectorAll('meta')
      .filter((meta) => (meta.getAttribute('http-equiv') ?? '').trim().toLowerCase() === 'refresh')
      .map((meta) => ({
        ruleId: ID,
        wcag: '2.2.1',
        severity: 'serious' as const,
        message: 'Page uses meta refresh to reload or redirect automatically.',
        target: describeTarget(meta),
        html: meta.outerHTML.slice(0, 160),
        fixable: false,
      }));
  },
};
