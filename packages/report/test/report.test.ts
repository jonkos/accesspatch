import { describe, it, expect } from 'vitest';
import type { IssueRecord } from '@accesspatch/store';
import { generateReport, summarizeIssues } from '../src/index.js';

const issue = (over: Partial<IssueRecord>): IssueRecord => ({
  id: 'i1',
  targetId: 't1',
  scanId: 's1',
  fingerprint: 'image-alt:abc',
  ruleId: 'image-alt',
  wcag: '1.1.1',
  severity: 'critical',
  message: 'Image is missing an alt attribute.',
  target: 'img[src="a.png"]',
  html: null,
  fixable: true,
  status: 'open',
  firstSeenScanId: 's1',
  lastSeenScanId: 's1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

describe('summarizeIssues', () => {
  it('counts by status and severity', () => {
    const summary = summarizeIssues([
      issue({ status: 'open' }),
      issue({ id: 'i2', ruleId: 'html-has-lang', severity: 'serious', status: 'fixed' }),
      issue({ id: 'i3', ruleId: 'html-has-lang', severity: 'serious', status: 'regressed' }),
    ]);

    expect(summary.byStatus).toEqual({ open: 1, fixed: 1, regressed: 1 });
    expect(summary.bySeverity.serious).toBe(2);
    expect(summary.bySeverity.critical).toBe(1);
  });
});

describe('generateReport', () => {
  it('renders an HTML report with metadata, standard and findings', () => {
    const html = generateReport({
      projectName: 'Acme',
      targetName: 'Main site',
      targetUrl: 'https://example.com',
      standard: 'WCAG 2.2 AA',
      generatedAt: '2026-01-02T00:00:00.000Z',
      issues: [issue({})],
    });

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Acme');
    expect(html).toContain('Main site');
    expect(html).toContain('WCAG 2.2 AA');
    expect(html).toContain('image-alt');
    expect(html).toContain('EN 301 549');
  });

  it('escapes HTML in issue data', () => {
    const html = generateReport({
      projectName: '<script>alert(1)</script>',
      targetName: 'Main site',
      targetUrl: 'https://example.com',
      standard: 'WCAG 2.2 AA',
      generatedAt: '2026-01-02T00:00:00.000Z',
      issues: [],
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
