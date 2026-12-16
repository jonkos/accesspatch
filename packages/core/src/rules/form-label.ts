import type { Rule } from '../types.js';
import type { HTMLElement } from 'node-html-parser';
import { describeTarget } from '../aria.js';

const ID = 'form-label';
const SKIP_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

export const formLabel: Rule = {
  id: ID,
  wcag: '3.3.2',
  severity: 'serious',
  description: 'Every form control must have an associated label or accessible name.',
  fixable: false,
  run(root) {
    return root
      .querySelectorAll('input, select, textarea')
      .filter((el) => {
        if (el.rawTagName === 'input') {
          const type = el.getAttribute('type')?.toLowerCase();
          if (type && SKIP_INPUT_TYPES.has(type)) return false;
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
        fixable: false,
      }));
  },
};

function hasAssociatedLabel(el: HTMLElement, root: HTMLElement): boolean {
  if (el.getAttribute('aria-label')?.trim()) return true;
  if (el.getAttribute('aria-labelledby')?.trim()) return true;
  if (el.getAttribute('title')?.trim()) return true;

  const id = el.getAttribute('id');
  if (id) {
    const forLabel = root
      .querySelectorAll('label')
      .some((label) => label.getAttribute('for') === id && label.textContent?.trim());
    if (forLabel) return true;
  }

  let parent = el.parentNode as HTMLElement | null;
  while (parent) {
    if (parent.rawTagName === 'label') return true;
    parent = parent.parentNode as HTMLElement | null;
  }

  return false;
}
