import { fixImageAlt } from './image-alt.js';
import type { FixResult } from '../types.js';

export { fixImageAlt } from './image-alt.js';

const fixers = [fixImageAlt];

/**
 * Applies every available fixer in sequence. Returns the new HTML and the list
 * of applied rule ids. HTML is only rewritten when something changed.
 */
export function fixHtml(html: string): FixResult {
  let current = html;
  const applied: string[] = [];

  for (const fixer of fixers) {
    const result = fixer(current);
    if (result.applied.length > 0) {
      current = result.html;
      applied.push(...result.applied);
    }
  }

  return { html: current, applied };
}
