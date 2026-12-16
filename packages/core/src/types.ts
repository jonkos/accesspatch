import type { HTMLElement } from 'node-html-parser';

export type Severity = 'minor' | 'moderate' | 'serious' | 'critical';

export interface Issue {
  ruleId: string;
  wcag: string;
  severity: Severity;
  message: string;
  target: string;
  html?: string;
  fixable: boolean;
}

export interface Rule {
  id: string;
  wcag: string;
  severity: Severity;
  description: string;
  fixable: boolean;
  run(root: HTMLElement): Issue[];
}

export interface FixResult {
  html: string;
  applied: string[];
}

export type FixConfidence = 'low' | 'medium' | 'high';

export interface FixContext {
  /** Language to set on <html> when lang is missing. */
  lang?: string;
  /** Title to use when <title> is missing or empty (falls back to first <h1>). */
  title?: string;
  /** Title to add to <iframe> elements without one (defaults to "Embedded content"). */
  iframeTitle?: string;
}

export interface Fixer {
  id: string;
  confidence: FixConfidence;
  fix(html: string, context: FixContext): FixResult;
}
