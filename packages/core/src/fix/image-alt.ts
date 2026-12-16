import { parse } from 'node-html-parser';
import type { Fixer, FixResult } from '../types.js';

/**
 * Adds an empty alt attribute to every <img> that has no alt attribute.
 * An empty alt marks the image as decorative; a human can improve the text later.
 */
export function fixImageAlt(html: string): FixResult {
  const root = parse(html);
  const applied: string[] = [];

  for (const img of root.querySelectorAll('img')) {
    if (img.getAttribute('alt') === undefined) {
      img.setAttribute('alt', '');
      applied.push('image-alt');
    }
  }

  return { html: applied.length ? root.toString() : html, applied };
}

export const imageAltFixer: Fixer = {
  id: 'image-alt',
  confidence: 'medium',
  fix: (html) => fixImageAlt(html),
};
