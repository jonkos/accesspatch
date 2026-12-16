import { parse, type HTMLElement } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

/** Adds scope="col" or scope="row" to header cells without a scope. */
export function fixTableHeaderScope(html: string): FixResult {
  const root = parse(html);
  const applied: string[] = [];

  for (const cell of root.querySelectorAll('th')) {
    if (cell.getAttribute('scope')?.trim()) continue;

    let inThead = false;
    let parent = cell.parentNode as HTMLElement | null;
    while (parent) {
      if (parent.rawTagName === 'thead') {
        inThead = true;
        break;
      }
      if (parent.rawTagName === 'tbody' || parent.rawTagName === 'tfoot') break;
      parent = parent.parentNode as HTMLElement | null;
    }

    cell.setAttribute('scope', inThead ? 'col' : 'row');
    applied.push('th-scope');
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const thScopeFixer: Fixer = {
  id: 'th-scope',
  confidence: 'high',
  fix: (html) => fixTableHeaderScope(html),
};
