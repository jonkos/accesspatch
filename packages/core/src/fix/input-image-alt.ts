import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

/** Adds an alt attribute to image inputs that have no accessible name. */
export function fixInputImageAlt(html: string): FixResult {
  const root = parse(html);
  const applied: string[] = [];

  for (const el of root.querySelectorAll('input')) {
    if (el.getAttribute('type')?.toLowerCase() !== 'image') continue;
    if (el.getAttribute('alt')?.trim() || el.getAttribute('aria-label')?.trim()) continue;
    const value =
      el.getAttribute('aria-label')?.trim() ||
      el.getAttribute('value')?.trim() ||
      el.getAttribute('title')?.trim() ||
      el.getAttribute('name')?.trim() ||
      'Submit';
    el.setAttribute('alt', value);
    applied.push('input-image-alt');
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const inputImageAltFixer: Fixer = {
  id: 'input-image-alt',
  confidence: 'medium',
  fix: (html) => fixInputImageAlt(html),
};
