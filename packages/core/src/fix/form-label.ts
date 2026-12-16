import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';
import { hasAssociatedLabel, NON_TEXT_INPUT_TYPES } from '../aria.js';

/**
 * Adds aria-label to unlabeled form controls that have a placeholder.
 * Controls without a placeholder are left alone (a human must decide the label).
 */
export function fixFormLabel(html: string): FixResult {
  const root = parse(html);
  const applied: string[] = [];

  for (const el of root.querySelectorAll('input, select, textarea')) {
    if (el.rawTagName === 'input') {
      const type = el.getAttribute('type')?.toLowerCase();
      if (type && NON_TEXT_INPUT_TYPES.has(type)) continue;
    }
    if (hasAssociatedLabel(el, root)) continue;

    const placeholder = el.getAttribute('placeholder')?.trim();
    if (!placeholder) continue;

    el.setAttribute('aria-label', placeholder);
    applied.push('form-label');
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const formLabelFixer: Fixer = {
  id: 'form-label',
  confidence: 'medium',
  fix: (html) => fixFormLabel(html),
};
