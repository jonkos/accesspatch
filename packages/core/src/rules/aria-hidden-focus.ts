import type { HTMLElement } from 'node-html-parser';
import type { Rule } from '../types.js';
import { describeTarget } from '../aria.js';

const ID = 'aria-hidden-focus';

function isFocusable(el: HTMLElement): boolean {
  if (el.getAttribute('disabled') !== undefined) return false;
  const tag = (el.rawTagName ?? '').toLowerCase();
  if (tag === 'input' && (el.getAttribute('type') ?? '').toLowerCase() === 'hidden') {
    return false;
  }
  if (tag === 'a') return el.getAttribute('href') !== undefined;
  if (tag === 'input' || tag === 'button' || tag === 'select' || tag === 'textarea' || tag === 'summary') {
    return true;
  }
  if (tag === 'audio' || tag === 'video') return el.getAttribute('controls') !== undefined;
  if (el.getAttribute('contenteditable') !== undefined) return true;
  if (el.getAttribute('tabindex') !== undefined) return true;
  return false;
}

export function hasFocusableContent(el: HTMLElement): boolean {
  if (isFocusable(el)) return true;
  return el.querySelectorAll('*').some((child) => isFocusable(child));
}

export const ariaHiddenFocus: Rule = {
  id: ID,
  wcag: '4.1.2',
  severity: 'serious',
  description: 'Elements hidden from assistive technology must not contain focusable controls.',
  fixable: true,
  run(root) {
    return root
      .querySelectorAll('[aria-hidden]')
      .filter(
        (el) =>
          (el.getAttribute('aria-hidden') ?? '').trim().toLowerCase() === 'true' &&
          hasFocusableContent(el),
      )
      .map((el) => ({
        ruleId: ID,
        wcag: '4.1.2',
        severity: 'serious' as const,
        message: 'aria-hidden element contains focusable content.',
        target: describeTarget(el),
        html: el.outerHTML.slice(0, 160),
        fixable: true,
      }));
  },
};
