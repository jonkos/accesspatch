import type { Issue, Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'heading-order';

export const headingOrder: Rule = {
  id: ID,
  wcag: '1.3.1',
  severity: 'moderate',
  description: 'Heading levels should not skip levels.',
  fixable: false,
  run(root) {
    const issues: Issue[] = [];
    let previous = 0;

    for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      const tag = heading.rawTagName ?? '';
      const level = Number(tag.slice(1));
      if (!Number.isFinite(level)) continue;

      if (previous > 0 && level > previous + 1) {
        issues.push({
          ruleId: ID,
          wcag: '1.3.1',
          severity: 'moderate',
          message: `Heading level jumps from h${previous} to h${level}.`,
          target: describeTarget(heading),
          html: heading.outerHTML.slice(0, 160),
          fixable: false,
        });
      }
      previous = level;
    }

    return issues;
  },
};
