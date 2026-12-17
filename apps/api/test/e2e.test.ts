import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { chromium } from 'playwright';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';
import type { MailMessage } from '../src/mailer.js';

const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url));
const hasWeb = existsSync(`${webDir}/index.html`);

(hasWeb ? describe : describe.skip)('Dashboard end-to-end smoke', () => {
  let app: FastifyInstance;
  let baseUrl: string;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    const repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'secret',
      webDir,
      publicUrl: 'http://127.0.0.1',
      billingClient: {
        provider: 'creem',
        createCheckoutSession: async () => ({ url: `${baseUrl}/?checkout=success` }),
        createBillingPortalSession: async () => ({ url: `${baseUrl}/` }),
        verifyWebhook: () => ({ type: 'noop', data: { object: {} } }),
      },
      publicScan: { allowPrivateUrls: true },
      mailer: {
        send: async (message) => {
          sent.push(message);
        },
      },
    });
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
      await page.getByRole('heading', { name: 'Start with one site', exact: true }).waitFor();
      await page.getByText(/Sample data/).waitFor();

      await page.getByLabel('Project name').fill('E2E project');
      await page.getByRole('button', { name: 'Create project', exact: true }).click();
      await page.getByRole('button', { name: 'E2E project', exact: true }).waitFor();
      expect(await page.textContent('body')).toContain('E2E project');

      const adminButton = page.getByRole('button', { name: 'Admin', exact: true });
      await adminButton.waitFor();
      await adminButton.click();
      await page.getByRole('heading', { name: 'Admin overview', exact: true }).waitFor();
      const totals = page.getByRole('region', { name: 'Usage totals' });
      await totals.getByText('Public scans', { exact: true }).waitFor();
      await totals.getByText('Pageviews', { exact: true }).waitFor();
      await page.getByRole('heading', { name: 'Users', exact: true }).waitFor();
      await page
        .getByRole('button', { name: 'Download leads CSV', exact: true })
        .waitFor();
      await page.getByRole('heading', { name: 'Recent leads', exact: true }).waitFor();
      await page.getByRole('button', { name: '7 days', exact: true }).click();
      await page.getByText(/Last 7 days/).waitFor();
      expect(new URL(page.url()).pathname).toBe('/admin');

      await page.getByRole('button', { name: 'Back to projects', exact: true }).click();
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
      expect(new URL(page.url()).pathname).toBe('/');
    } finally {
      await browser.close();
    }
  }, 60000);

  it('starts checkout from a pricing intent with a short project form', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.addInitScript(() => {
        localStorage.setItem('accesspatch_token', 'secret');
      });

      await page.goto(`${baseUrl}/?plan=pro`, { waitUntil: 'load' });
      await page.getByRole('heading', { name: 'Upgrade to Pro', exact: true }).waitFor();
      await page.getByLabel('Project', { exact: true }).selectOption('__new__');
      await page.getByLabel('Project name', { exact: true }).fill('Upgrade flow project');
      await page
        .getByRole('button', { name: /Continue to checkout/, exact: false })
        .click();
      await page.waitForURL(/checkout=success/, { timeout: 15000 });
      await page.getByRole('button', { name: 'Upgrade flow project', exact: true }).waitFor();
      await page.getByText(/Checkout complete/).waitFor();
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
      expect(await page.getByRole('button', { name: 'Admin', exact: true }).count()).toBe(0);
      await page.getByLabel('Project name').fill('Account project');
      await page.getByRole('button', { name: 'Create project', exact: true }).click();
      await page.getByRole('button', { name: 'Account project', exact: true }).waitFor();

      await page.getByRole('button', { name: 'Account project', exact: true }).click();
      await page.getByRole('heading', { name: 'Account project', exact: true }).waitFor();
      await page.getByText(/targets 0\/1/).waitFor();
      await page.getByRole('heading', { name: 'No targets yet', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'Recent activity', exact: true }).waitFor();
      await page.getByText('project.created', { exact: true }).waitFor();

      await page.getByLabel('Frequency').selectOption('weekly');
      await page.getByRole('button', { name: 'Save digest settings', exact: true }).click();
      await page.getByText('Digest frequency set to weekly.').waitFor();
      await page.getByRole('button', { name: 'Send digest now', exact: true }).click();
      await page.getByText('Digest sent to 1 member(s).', { exact: true }).waitFor();

      const downloadPromise = page.waitForEvent('download');
      await page
        .getByRole('button', { name: 'Download evidence pack (ZIP)', exact: true })
        .click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/\.zip$/);
      await page.getByText('Evidence pack downloaded.', { exact: true }).waitFor();

      await page.getByRole('button', { name: 'Account', exact: true }).click();
      await page.getByRole('heading', { name: 'Account', exact: true }).waitFor();
      await page.getByText(/Signed in as e2e-/).waitFor();
    } finally {
      await browser.close();
    }
  }, 60000);

  it('invites a teammate by email and accepts the invite in the dashboard', async () => {
    const browser = await chromium.launch({ headless: true });
    const ownerEmail = `owner-invite-${Date.now()}@example.com`;
    const inviteeEmail = `invitee-${Date.now()}@example.com`;
    const projectName = `Invite e2e ${Date.now()}`;
    try {
      const ownerPage = await browser.newPage();
      await ownerPage.goto(baseUrl, { waitUntil: 'load' });
      await ownerPage.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
      await ownerPage
        .getByRole('button', { name: 'New here? Create account', exact: true })
        .click();
      await ownerPage.getByLabel('Name').fill('Invite Owner');
      await ownerPage.getByLabel('Email').fill(ownerEmail);
      await ownerPage.getByLabel('Password').fill('password123');
      await ownerPage.getByRole('button', { name: 'Create account', exact: true }).click();
      await ownerPage.getByRole('heading', { name: 'Projects', exact: true }).waitFor();

      await ownerPage.getByLabel('Project name').fill(projectName);
      await ownerPage.getByRole('button', { name: 'Create project', exact: true }).click();
      await ownerPage.getByRole('button', { name: projectName, exact: true }).click();
      await ownerPage.getByRole('heading', { name: projectName, exact: true }).waitFor();

      await ownerPage.getByLabel('Invite email').fill(inviteeEmail);
      await ownerPage.getByLabel('Role', { exact: true }).selectOption('editor');
      await ownerPage.getByRole('button', { name: 'Send invite', exact: true }).click();
      await ownerPage.getByText(`Invitation sent to ${inviteeEmail}.`).waitFor();
      const inviteRow = ownerPage.locator('tr', { hasText: inviteeEmail });
      await inviteRow.getByText('pending', { exact: true }).waitFor();

      const message = sent[sent.length - 1];
      expect(message.to).toBe(inviteeEmail);
      const match = message.text.match(/invite=([a-f0-9]+)/);
      expect(match).not.toBeNull();
      const token = match?.[1] as string;

      const inviteePage = await browser.newPage();
      await inviteePage.goto(`${baseUrl}/?invite=${token}`, { waitUntil: 'load' });
      await inviteePage.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
      await inviteePage
        .getByText('Sign in or create an account to accept your project invitation.')
        .waitFor();
      await inviteePage
        .getByRole('button', { name: 'New here? Create account', exact: true })
        .click();
      await inviteePage.getByLabel('Name').fill('Invite Teammate');
      await inviteePage.getByLabel('Email').fill(inviteeEmail);
      await inviteePage.getByLabel('Password').fill('password123');
      await inviteePage.getByRole('button', { name: 'Create account', exact: true }).click();
      await inviteePage.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
      await inviteePage.getByRole('button', { name: projectName, exact: true }).waitFor();
      await inviteePage.getByText(new RegExp(`Joined ${projectName} as editor`)).waitFor();
      await inviteePage.getByRole('button', { name: projectName, exact: true }).click();
      await inviteePage.getByRole('heading', { name: projectName, exact: true }).waitFor();
      expect(
        await inviteePage.getByLabel(`Role for ${inviteeEmail}`).inputValue(),
      ).toBe('editor');
    } finally {
      await browser.close();
    }
  }, 60000);

  it('runs a public scan from the /scan page without signing in', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        '<!doctype html><html lang="en"><head><title>Public scan e2e</title></head><body><main><h1>Hello</h1><img src="a.png"></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No scan server address');
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(`${baseUrl}/scan`, { waitUntil: 'load' });
      await page
        .getByRole('heading', { name: 'Scan a page for accessibility issues', exact: true })
        .waitFor();
      await page.getByLabel('Page URL').fill(`http://127.0.0.1:${address.port}/`);
      await page.getByRole('button', { name: 'Scan page', exact: true }).click();
      await page.getByRole('heading', { name: 'Issues', exact: true }).waitFor();
      await page.getByText('image-alt', { exact: true }).waitFor();
      await page.getByText(/Fixers available:/).waitFor();
      expect(page.url()).toMatch(/\/scan\/[a-f0-9]{48}$/);
      await page.getByRole('button', { name: 'Copy share link', exact: true }).waitFor();

      await page.getByLabel('Email', { exact: true }).fill('scan-lead@example.com');
      await page.getByRole('button', { name: 'Save email', exact: true }).click();
      await page.getByText(/Thanks — we saved your email/).waitFor();

      const shareUrl = page.url();
      await page.goto(shareUrl, { waitUntil: 'load' });
      await page.getByRole('heading', { name: 'Issues', exact: true }).waitFor();
      await page.getByText('image-alt', { exact: true }).waitFor();
      await page.getByRole('link', { name: 'Sign in / create account', exact: true }).waitFor();
    } finally {
      await browser.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 60000);

  it('resets a password through the emailed link and signs in with it', async () => {
    const browser = await chromium.launch({ headless: true });
    const email = `reset-e2e-${Date.now()}@example.com`;
    try {
      const page = await browser.newPage();
      await page.goto(baseUrl, { waitUntil: 'load' });
      await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();

      await page.getByRole('button', { name: 'New here? Create account', exact: true }).click();
      await page.getByRole('heading', { name: 'Create account', exact: true }).waitFor();
      await page.getByLabel('Name').fill('Reset User');
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill('password123');
      await page.getByRole('button', { name: 'Create account', exact: true }).click();
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();

      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Forgot password?', exact: true }).click();
      await page.getByRole('heading', { name: 'Reset password', exact: true }).waitFor();
      await page.getByLabel('Email').fill(email);
      await page.getByRole('button', { name: 'Send reset link', exact: true }).click();
      await page.getByText(/reset link is on its way/).waitFor();

      const message = sent[sent.length - 1];
      expect(message.to).toBe(email);
      const match = message.text.match(/reset=([a-f0-9]+)/);
      expect(match).not.toBeNull();
      const token = match?.[1] as string;

      await page.goto(`${baseUrl}/?reset=${token}`, { waitUntil: 'load' });
      await page.getByRole('heading', { name: 'Reset password', exact: true }).waitFor();
      await page.getByLabel('New password', { exact: true }).fill('newpassword123');
      await page.getByLabel('Confirm new password', { exact: true }).fill('newpassword123');
      await page.getByRole('button', { name: 'Update password', exact: true }).click();
      await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
      await page.getByText(/Password updated/).waitFor();

      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill('newpassword123');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  }, 60000);
});
