import type { HTMLElement } from 'node-html-parser';

/** Best-effort accessible name for a link or button. */
export function accessibleName(el: HTMLElement, root: HTMLElement): string {
  const ariaLabel = el.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel;

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    for (const id of labelledBy.split(/\s+/)) {
      if (!id) continue;
      const ref = root.querySelector(`[id="${escapeAttr(id)}"]`);
      const text = ref?.textContent?.trim();
      if (text) return text;
    }
  }

  const title = el.getAttribute('title')?.trim();
  if (title) return title;

  const text = el.textContent?.trim();
  if (text) return text;

  const img = el.querySelector('img');
  const alt = img?.getAttribute('alt')?.trim();
  if (alt) return alt;

  return '';
}

function escapeAttr(value: string): string {
  return value.replace(/["\\]/g, '\\$&');
}

/** Input types that are not expected to have a visible label. */
export const NON_TEXT_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

/** True when a form control has an accessible label (aria, title, label[for] or wrapping label). */
export function hasAssociatedLabel(el: HTMLElement, root: HTMLElement): boolean {
  if (el.getAttribute('aria-label')?.trim()) return true;
  if (el.getAttribute('aria-labelledby')?.trim()) return true;
  if (el.getAttribute('title')?.trim()) return true;

  const id = el.getAttribute('id');
  if (id) {
    const forLabel = root
      .querySelectorAll('label')
      .some((label) => label.getAttribute('for') === id && label.textContent?.trim());
    if (forLabel) return true;
  }

  let parent = el.parentNode as HTMLElement | null;
  while (parent) {
    if (parent.rawTagName === 'label') return true;
    parent = parent.parentNode as HTMLElement | null;
  }

  return false;
}

/** Short human-readable locator for an issue. */
export function describeTarget(el: HTMLElement): string {
  const tag = el.rawTagName ?? 'element';
  const id = el.getAttribute('id');
  if (id) return `${tag}#${id}`;
  const src = el.getAttribute('src');
  if (src) return `${tag}[src="${src}"]`;
  const href = el.getAttribute('href');
  if (href) return `${tag}[href="${href}"]`;
  return tag;
}
