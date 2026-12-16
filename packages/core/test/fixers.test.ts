import { describe, it, expect } from 'vitest';
import {
  scanHtml,
  fixHtml,
  fixHtmlLang,
  fixDocumentTitle,
  fixerCatalog,
} from '../src/index.js';

describe('fixHtmlLang', () => {
  it('sets lang when missing', () => {
    const html = `<html><head><title>x</title></head><body></body></html>`;
    const res = fixHtmlLang(html, 'sr');

    expect(res.applied).toEqual(['html-has-lang']);
    expect(res.html).toContain('lang="sr"');
    expect(scanHtml(res.html).map((i) => i.ruleId)).not.toContain('html-has-lang');
  });

  it('does not overwrite an existing lang', () => {
    const html = `<html lang="fr"><head><title>x</title></head><body></body></html>`;
    expect(fixHtmlLang(html, 'en').applied).toEqual([]);
  });
});

describe('fixDocumentTitle', () => {
  it('uses the explicit title', () => {
    const html = `<html lang="en"><head></head><body><h1>Hello</h1></body></html>`;
    const res = fixDocumentTitle(html, 'My page');

    expect(res.applied).toEqual(['document-title']);
    expect(res.html).toContain('<title>My page</title>');
    expect(scanHtml(res.html).map((i) => i.ruleId)).not.toContain('document-title');
  });

  it('falls back to the first h1', () => {
    const html = `<html lang="en"><head></head><body><h1>Hello</h1></body></html>`;
    const res = fixDocumentTitle(html);

    expect(res.applied).toEqual(['document-title']);
    expect(res.html).toContain('<title>Hello</title>');
  });

  it('fills an empty title element', () => {
    const html = `<html lang="en"><head><title></title></head><body><h1>Hello</h1></body></html>`;
    const res = fixDocumentTitle(html);

    expect(res.applied).toEqual(['document-title']);
    expect(res.html).toContain('<title>Hello</title>');
  });

  it('does nothing when there is no title or h1', () => {
    const html = `<html lang="en"><head></head><body><p>x</p></body></html>`;
    expect(fixDocumentTitle(html).applied).toEqual([]);
  });
});

describe('fixHtml with context', () => {
  it('applies all fixers when context is given', () => {
    const html = `<html><head></head><body><h1>Hello</h1><img src="a.png"></body></html>`;
    const res = fixHtml(html, { lang: 'en', title: 'Home' });

    expect(res.applied).toEqual(['image-alt', 'html-has-lang', 'document-title']);
    expect(scanHtml(res.html)).toEqual([]);
  });
});

describe('fixerCatalog', () => {
  it('lists fixers with confidence', () => {
    const ids = fixerCatalog().map((f) => f.id);
    expect(ids).toContain('image-alt');
    expect(ids).toContain('html-has-lang');
    expect(ids).toContain('document-title');
  });
});
