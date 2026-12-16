import type { Rule } from '../types.js';

const ID = 'meta-viewport';

export function viewportBlocksZoom(content: string): boolean {
  if (/user-scalable\s*=\s*(no|0)\b/i.test(content)) return true;
  const maxScale = content.match(/maximum-scale\s*=\s*([0-9.]+)/i);
  if (maxScale && Number.parseFloat(maxScale[1]) < 2) return true;
  return false;
}

export const metaViewport: Rule = {
  id: ID,
  wcag: '1.4.4',
  severity: 'serious',
  description: 'The viewport meta tag must not disable or limit zoom.',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('meta')
      .filter((meta) => meta.getAttribute('name')?.toLowerCase() === 'viewport')
      .filter((meta) => viewportBlocksZoom(meta.getAttribute('content') ?? ''))
      .map((meta) => ({
        ruleId: ID,
        wcag: '1.4.4',
        severity: 'serious' as const,
        message: 'Viewport disables or limits page zoom.',
        target: 'meta[name="viewport"]',
        html: meta.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
