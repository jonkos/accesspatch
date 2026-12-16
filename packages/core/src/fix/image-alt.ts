import { parse } from 'node-html-parser';
import type { FixResult } from '../types.js';

/**
 * Adds alt="" to every <img> that has no alt attribute.
 * Empty alt marks the image as decorative; a human can improve the text later.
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

  return { html: root.toString(), applied };
}
