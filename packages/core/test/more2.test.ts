import { describe, it, expect } from 'vitest';
import { scanHtml, fixMetaViewport, fixInputImageAlt, fixHtml } from '../src/index.js';

const shell = (head: string, body: string) =>
  `<html lang="en"><head><title>x</title>${head}</head><body><a href="#main">Skip to main content</a><main id="main">${body}</main></body></html>`;

describe('meta-viewport', () => {
  it('flags viewports that disable or limit zoom', () => {
    const disabled = shell('<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">', '<h1>Hi</h1>');
    expect(scanHtml(disabled).map((issue) => issue.ruleId)).toContain('meta-viewport');
    const limited = shell('<meta name="viewport" content="width=device-width, maximum-scale=1">', '<h1>Hi</h1>');
    expect(scanHtml(limited).filter((issue) => issue.ruleId === 'meta-viewport')).toHaveLength(1);
  });

  it('accepts zoom-friendly viewports', () => {
    const ok = shell('<meta name="viewport" content="width=device-width, initial-scale=1">', '<h1>Hi</h1>');
    expect(scanHtml(ok).map((issue) => issue.ruleId)).not.toContain('meta-viewport');
    const scaled = shell('<meta name="viewport" content="width=device-width, maximum-scale=2">', '<h1>Hi</h1>');
    expect(scanHtml(scaled).map((issue) => issue.ruleId)).not.toContain('meta-viewport');
  });

  it('removes zoom-blocking directives and keeps the rest', () => {
    const html = shell(
      '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">',
      '<h1>Hi</h1>',
    );
    const res = fixMetaViewport(html);
    expect(res.applied).toEqual(['meta-viewport']);
    expect(res.html).toContain('content="width=device-width, initial-scale=1"');
    expect(res.html).not.toContain('user-scalable');
    expect(res.html).not.toContain('maximum-scale');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('meta-viewport');
  });

  it('falls back to a sensible viewport when only blocking directives exist', () => {
    const html = shell('<meta name="viewport" content="user-scalable=no">', '<h1>Hi</h1>');
    const res = fixMetaViewport(html);
    expect(res.html).toContain('content="width=device-width, initial-scale=1"');
  });
});

describe('input-image-alt', () => {
  const html = shell(
    '',
    '<h1>Hi</h1><input type="image" src="go.png" name="go"><input type="image" src="ok.png" alt="Save">',
  );

  it('flags image inputs without alt or aria-label', () => {
    const issues = scanHtml(html).filter((issue) => issue.ruleId === 'input-image-alt');
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('Image input');
  });

  it('adds alt from name/value/title and leaves valid inputs alone', () => {
    const res = fixInputImageAlt(html);
    expect(res.applied).toEqual(['input-image-alt']);
    expect(res.html).toContain('alt="go"');
    expect(res.html).toContain('alt="Save"');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('input-image-alt');
  });

  it('fixHtml applies both new fixers', () => {
    const broken = shell(
      '<meta name="viewport" content="width=device-width, user-scalable=no">',
      '<h1>Hi</h1><input type="image" src="go.png" value="Search">',
    );
    const res = fixHtml(broken);
    expect(res.applied).toEqual(
      expect.arrayContaining(['meta-viewport', 'input-image-alt']),
    );
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('meta-viewport');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('input-image-alt');
  });
});
