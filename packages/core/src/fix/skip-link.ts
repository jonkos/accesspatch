import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

/**
 * Inserts a "Skip to main content" link at the start of <body> and gives the
 * <main> landmark an id if needed. Does nothing when the page already has a
 * skip link or no <main> element.
 */
export function fixSkipLink(html: string): FixResult {
  const root = parse(html);

  const hasSkip = root
    .querySelectorAll('a[href^="#"]')
    .some((link) => /skip/i.test(link.textContent ?? ''));
  if (hasSkip) return { html, applied: [] };

  const body = root.querySelector('body');
  const main = root.querySelector('main');
  if (!body || !main) return { html, applied: [] };

  let id = main.getAttribute('id')?.trim();
  if (!id) {
    id = 'accesspatch-main';
    main.setAttribute('id', id);
  }

  body.insertAdjacentHTML(
    'afterbegin',
    `<a class="accesspatch-skip-link" href="#${id}">Skip to main content</a>`,
  );

  return { html: root.toString(), applied: ['skip-link'] };
}

export const skipLinkFixer: Fixer = {
  id: 'skip-link',
  confidence: 'medium',
  fix: (html) => fixSkipLink(html),
};
