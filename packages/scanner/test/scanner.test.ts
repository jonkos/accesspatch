import { describe, it, expect } from 'vitest';
import { scanUrl } from '../src/index.js';

const fixtureUrl = new URL('./fixture.html', import.meta.url).href;

describe('scanUrl', () => {
  it('reports axe violations and marks fixable rules', async () => {
    const issues = await scanUrl(fixtureUrl, { timeoutMs: 20000 });

    const imageAlt = issues.find((issue) => issue.ruleId === 'axe:image-alt');
    expect(imageAlt).toBeDefined();
    expect(imageAlt?.fixable).toBe(true);
    expect(imageAlt?.wcag).toBe('1.1.1');
    expect(imageAlt?.severity).toBe('critical');
  }, 60000);
});
