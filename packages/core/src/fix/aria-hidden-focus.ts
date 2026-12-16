import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';
import { hasFocusableContent } from '../rules/aria-hidden-focus.js';

/**
 * Removes aria-hidden="true" from elements that still contain focusable
 * controls. This is a low-confidence structural fix: a human should review
 * whether the hidden content should be removed or made non-focusable instead.
 */
export function fixAriaHiddenFocus(html: string): FixResult {
  const root = parse(html);
  const applied: string[] = [];

  for (const el of root.querySelectorAll('[aria-hidden]')) {
    if ((el.getAttribute('aria-hidden') ?? '').trim().toLowerCase() !== 'true') continue;
    if (!hasFocusableContent(el)) continue;
    el.removeAttribute('aria-hidden');
    applied.push('aria-hidden-focus');
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const ariaHiddenFocusFixer: Fixer = {
  id: 'aria-hidden-focus',
  confidence: 'low',
  fix: (html) => fixAriaHiddenFocus(html),
};
