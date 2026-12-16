import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { chromium } from 'playwright';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';

const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url));
const hasWeb = existsSync(`${webDir}/index.html`);

(hasWeb ? describe : describe.skip)('Dashboard end-to-end smoke', () => {
  let app: FastifyInstance;
  let baseUrl: string;

  beforeAll(async () => {
    const repo = new InMemoryRepository();
    app = await buildApp({ repo, token: 'secret', webDir });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('No server address');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('loads the dashboard, signs in with a token and creates a project', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.addInitScript(() => {
        localStorage.setItem('accesspatch_token', 'secret');
      });

      await page.goto(baseUrl, { waitUntil: 'load' });
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();

      await page.getByLabel('Project name').fill('E2E project');
      await page.getByRole('button', { name: 'Create project', exact: true }).click();
      await page.getByRole('button', { name: 'E2E project', exact: true }).waitFor();
      expect(await page.textContent('body')).toContain('E2E project');
    } finally {
      await browser.close();
    }
  }, 60000);

  it('registers through the dashboard and creates a project', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(baseUrl, { waitUntil: 'load' });
      await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();

      await page.getByRole('button', { name: 'New here? Create account', exact: true }).click();
      await page.getByRole('heading', { name: 'Create account', exact: true }).waitFor();

      await page.getByLabel('Name').fill('E2E User');
      await page.getByLabel('Email').fill(`e2e-${Date.now()}@example.com`);
      await page.getByLabel('Password').fill('password123');
      await page.getByRole('button', { name: 'Create account', exact: true }).click();

      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
      await page.getByLabel('Project name').fill('Account project');
      await page.getByRole('button', { name: 'Create project', exact: true }).click();
      await page.getByRole('button', { name: 'Account project', exact: true }).waitFor();

      await page.getByRole('button', { name: 'Account project', exact: true }).click();
      await page.getByRole('heading', { name: 'Account project', exact: true }).waitFor();
      await page.getByText(/targets 0\/1/).waitFor();

      await page.getByRole('button', { name: 'Account', exact: true }).click();
      await page.getByRole('heading', { name: 'Account', exact: true }).waitFor();
      await page.getByText(/Signed in as e2e-/).waitFor();
    } finally {
      await browser.close();
    }
  }, 60000);
});
