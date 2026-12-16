import { fixHtml } from '@accesspatch/core';
import type { FixContext } from '@accesspatch/core';

export interface FileChange {
  path: string;
  before: string;
  after: string;
  applied: string[];
}

export function isHtmlPath(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith('.html') || lower.endsWith('.htm');
}

/** Applies AccessPatch fixers to every HTML file in a path -> content map. */
export function applyFixesToHtmlFiles(
  files: Record<string, string>,
  context: FixContext = {},
): FileChange[] {
  const changes: FileChange[] = [];

  for (const [path, before] of Object.entries(files)) {
    if (!isHtmlPath(path)) continue;
    const result = fixHtml(before, context);
    if (result.applied.length > 0) {
      changes.push({ path, before, after: result.html, applied: result.applied });
    }
  }

  return changes;
}
