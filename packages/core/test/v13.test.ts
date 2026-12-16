import { describe, it, expect } from 'vitest';
import { scanHtml, fixPositiveTabindex } from '../src/index.js';

const shell = (body: string) =>
  `<html lang="en"><head><title>x</title></head><body><a href="#main">Skip to main content</a><main id="main">${body}</main></body></html>`;

describe('positive-tabindex', () => {
  it('flags and fixes positive tabindex values', () => {
    const html = shell(
      '<button tabindex="3">Save</button><a href="/x" tabindex="0">Home</a>',
    );

    expect(scanHtml(html).map((issue) => issue.ruleId)).toContain('positive-tabindex');

    const res = fixPositiveTabindex(html);
    expect(res.applied).toEqual(['positive-tabindex']);
    expect(res.html).toContain('tabindex="0"');
    expect(res.html).not.toContain('tabindex="3"');
    expect(scanHtml(res.html).map((issue) => issue.ruleId)).not.toContain('positive-tabindex');
  });

  it('accepts tabindex 0 and -1', () => {
    const html = shell(
      '<button tabindex="0">Save</button><a href="/x" tabindex="-1">Skip</a>',
    );
    expect(scanHtml(html).map((issue) => issue.ruleId)).not.toContain('positive-tabindex');
  });
});

describe('empty-heading', () => {
  it('flags headings without text', () => {
    const html = shell('<h1>Title</h1><h2></h2>');
    const issues = scanHtml(html).filter((issue) => issue.ruleId === 'empty-heading');
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('h2');
  });

  it('accepts headings with text', () => {
    const html = shell('<h1>Title</h1><h2>Subtitle</h2>');
    expect(scanHtml(html).map((issue) => issue.ruleId)).not.toContain('empty-heading');
  });
});

describe('heading-order', () => {
  it('flags skipped heading levels', () => {
    const html = shell('<h1>Title</h1><h3>Jump</h3>');
    const issues = scanHtml(html).filter((issue) => issue.ruleId === 'heading-order');
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('h1 to h3');
  });

  it('accepts sequential headings', () => {
    const html = shell('<h1>Title</h1><h2>Sub</h2><h3>Subsub</h3>');
    expect(scanHtml(html).filter((issue) => issue.ruleId === 'heading-order')).toEqual([]);
  });
});
