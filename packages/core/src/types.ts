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
