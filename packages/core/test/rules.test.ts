import { describe, it, expect } from 'vitest';
import { scanHtml, fixHtml, fixImageAlt } from '../src/index.js';

const clean = `<!doctype html>
<html lang="en">
  <head><title>Example</title></head>
  <body>
    <a href="#main">Skip to main content</a>
    <main id="main">
      <img src="a.png" alt="A">
      <a href="/x">Home</a>
      <button type="button">Save</button>
      <label for="email">Email</label>
      <input id="email" type="email">
    </main>
  </body>
</html>`;

describe('scanHtml', () => {
  it('reports no issues for clean markup', () => {
    expect(scanHtml(clean)).toEqual([]);
  });

  it('detects missing lang, title, alt, link name, button name and form label', () => {
    const html = `<html><head></head><body>
      <img src="a.png">
      <a href="/x"></a>
      <button></button>
      <input type="email">
    </body></html>`;

    const ids = scanHtml(html)
      .map((issue) => issue.ruleId)
      .sort();

    expect(ids).toEqual([
      'button-name',
      'document-title',
      'form-label',
      'html-has-lang',
      'image-alt',
      'link-name',
    ]);
  });

  it('treats alt="" as a present alt attribute', () => {
    const html = `<html lang="en"><head><title>x</title></head><body>
      <img src="a.png" alt="">
    </body></html>`;

    expect(scanHtml(html)).toEqual([]);
  });

  it('accepts aria-label as an accessible name', () => {
    const html = `<html lang="en"><head><title>x</title></head><body>
      <a href="/x" aria-label="Home"></a>
      <button aria-label="Close"></button>
      <input type="email" aria-label="Email">
    </body></html>`;

    expect(scanHtml(html)).toEqual([]);
  });
});

describe('fixHtml', () => {
  it('applies available fixers and leaves clean HTML untouched', () => {
    const bad = `<html lang="en"><head><title>x</title></head><body><img src="a.png"></body></html>`;
    const fixed = fixHtml(bad);
    expect(fixed.applied).toEqual(['image-alt']);
    expect(scanHtml(fixed.html).map((issue) => issue.ruleId)).not.toContain('image-alt');

    const clean = `<html lang="en"><head><title>x</title></head><body><p>ok</p></body></html>`;
    const untouched = fixHtml(clean);
    expect(untouched.applied).toEqual([]);
    expect(untouched.html).toBe(clean);
  });
});

describe('additional rules and fixers', () => {
  it('detects meta refresh and aria-hidden focusable content', () => {
    const html = `<html lang="en"><head><title>x</title><meta http-equiv="refresh" content="5;url=/next"></head><body>
      <div aria-hidden="true"><a href="/x">Hidden link</a></div>
      <main id="main"><p>Content</p></main>
    </body></html>`;
    const ids = scanHtml(html).map((issue) => issue.ruleId);
    expect(ids).toContain('meta-refresh');
    expect(ids).toContain('aria-hidden-focus');
  });

  it('fixes aria-hidden focusable content and leaves safe aria-hidden content alone', () => {
    const html = `<html lang="en"><head><title>x</title></head><body>
      <div aria-hidden="true"><button>Menu</button></div>
      <span aria-hidden="true">Decorative</span>
    </body></html>`;
    const fixed = fixHtml(html);
    expect(fixed.applied).toContain('aria-hidden-focus');
    expect(scanHtml(fixed.html).map((issue) => issue.ruleId)).not.toContain('aria-hidden-focus');
    expect(fixed.html).toContain('aria-hidden="true"');
  });
});

describe('fixImageAlt', () => {
  it('adds alt="" to images missing alt', () => {
    const html = `<html lang="en"><head><title>x</title></head><body>
      <img src="a.png">
    </body></html>`;

    const result = fixImageAlt(html);

    expect(result.applied).toEqual(['image-alt']);
    expect(scanHtml(result.html).map((issue) => issue.ruleId)).not.toContain('image-alt');
  });

  it('leaves existing alt text untouched', () => {
    const html = `<html lang="en"><head><title>x</title></head><body>
      <img src="a.png" alt="A cat">
    </body></html>`;

    const result = fixImageAlt(html);

    expect(result.applied).toEqual([]);
    expect(result.html).toContain('alt="A cat"');
  });
});
