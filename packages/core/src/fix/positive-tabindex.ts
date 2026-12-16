import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

/** Resets positive tabindex values to 0, keeping elements focusable in DOM order. */
export function fixPositiveTabindex(html: string): FixResult {
  const root = parse(html);
  const applied: string[] = [];

  for (const el of root.querySelectorAll('[tabindex]')) {
    const value = Number(el.getAttribute('tabindex'));
    if (Number.isFinite(value) && value > 0) {
      el.setAttribute('tabindex', '0');
      applied.push('positive-tabindex');
    }
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const positiveTabindexFixer: Fixer = {
  id: 'positive-tabindex',
  confidence: 'medium',
  fix: (html) => fixPositiveTabindex(html),
};
