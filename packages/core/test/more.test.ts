import { describe, it, expect } from 'vitest';
import {
  scanHtml,
  fixHtml,
  fixIframeTitle,
  fixFormLabel,
  fixTableHeaderScope,
  fixSkipLink,
} from '../src/index.js';

describe('iframe-title', () => {
  const html = `<html lang="en"><head><title>x</title></head><body><main><iframe src="https://example.com"></iframe></main></body></html>`;

  it('reports and fixes a missing iframe title', () => {
    expect(scanHtml(html).map((issue) => issue.ruleId)).toContain('iframe-title');

    const res = fixIframeTitle(html, 'Map');
    expect(res.applied).toEqual(['iframe-title']);
    expect(res.html).toContain('title="Map"');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('iframe-title');
  });

  it('uses a default title when none is provided', () => {
    const res = fixIframeTitle(html);
    expect(res.html).toContain('title="Embedded content"');
  });
});

describe('form-label fixer', () => {
  const html = `<html lang="en"><head><title>x</title></head><body><main><input type="email" placeholder="Email"></main></body></html>`;

  it('adds aria-label from the placeholder', () => {
    expect(scanHtml(html).map((issue) => issue.ruleId)).toContain('form-label');

    const res = fixFormLabel(html);
    expect(res.applied).toEqual(['form-label']);
    expect(res.html).toContain('aria-label="Email"');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('form-label');
  });

  it('does nothing when there is no placeholder', () => {
    const noPlaceholder = `<html lang="en"><head><title>x</title></head><body><main><input type="email"></main></body></html>`;
    expect(fixFormLabel(noPlaceholder).applied).toEqual([]);
  });
});

describe('th-scope', () => {
  const html = `<html lang="en"><head><title>x</title></head><body><main><table><thead><tr><th>Name</th></tr></thead><tbody><tr><th>Row</th><td>1</td></tr></tbody></table></main></body></html>`;

  it('reports and fixes header cell scope', () => {
    expect(scanHtml(html).filter((issue) => issue.ruleId === 'th-scope')).toHaveLength(2);

    const res = fixTableHeaderScope(html);
    expect(res.applied).toEqual(['th-scope', 'th-scope']);
    expect(res.html).toContain('scope="col"');
    expect(res.html).toContain('scope="row"');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('th-scope');
  });
});

describe('skip-link', () => {
  const html = `<html lang="en"><head><title>x</title></head><body><main><h1>Hi</h1></main></body></html>`;

  it('reports and fixes a missing skip link', () => {
    expect(scanHtml(html).map((issue) => issue.ruleId)).toContain('skip-link');

    const res = fixSkipLink(html);
    expect(res.applied).toEqual(['skip-link']);
    expect(res.html).toContain('Skip to main content');
    expect(res.html).toContain('id="accesspatch-main"');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('skip-link');
  });

  it('does nothing without a main element', () => {
    const noMain = `<html lang="en"><head><title>x</title></head><body><p>x</p></body></html>`;
    expect(fixSkipLink(noMain).applied).toEqual([]);
    expect(scanHtml(noMain).map((issue) => issue.ruleId)).not.toContain('skip-link');
  });

  it('keeps an existing main id', () => {
    const withId = `<html lang="en"><head><title>x</title></head><body><main id="content"><h1>Hi</h1></main></body></html>`;
    const res = fixSkipLink(withId);
    expect(res.html).toContain('href="#content"');
  });
});

describe('fixHtml with all fixers', () => {
  it('applies every fixer and leaves a clean page', () => {
    const html = `<html><head></head><body><main><h1>Hi</h1><img src="a.png"><iframe src="b"></iframe><input type="email" placeholder="Email"><table><thead><tr><th>Name</th></tr></thead></table></main></body></html>`;

    const res = fixHtml(html, { lang: 'en' });

    expect(res.applied).toEqual([
      'image-alt',
      'html-has-lang',
      'document-title',
      'iframe-title',
      'form-label',
      'th-scope',
      'skip-link',
    ]);
    expect(scanHtml(res.html)).toEqual([]);
  });
});
