import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';
import type { MailMessage } from '../src/mailer.js';
import { hashToken } from '../src/auth.js';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('Password reset by email', () => {
  let repo: InMemoryRepository;
  let app: FastifyInstance;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({
      repo,
      token: 'admin-token',
      webDir: null,
      publicUrl: 'https://app.example.com',
      passwordResetTtlMs: 30 * 60 * 1000,
      mailer: {
        send: async (message) => {
          sent.push(message);
        },
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('emails a single-use link, resets the password and revokes sessions', async () => {
    const registered = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'reset@example.com', password: 'password123', name: 'Reset' },
      })
    ).json();
    const second = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'reset@example.com', password: 'password123' },
      })
    ).json();

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      payload: { email: 'nobody@example.com' },
    });
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(0);

    const forgot = await app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      payload: { email: 'reset@example.com' },
    });
    expect(forgot.statusCode).toBe(200);
    expect(forgot.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('reset@example.com');
    expect(sent[0].subject).toContain('Reset');

    const match = sent[0].text.match(/reset=([a-f0-9]+)/);
    expect(match).not.toBeNull();
    const token = match?.[1] as string;
    expect(sent[0].text).toContain('https://app.example.com/?reset=');
    expect(sent[0].html).toContain('https://app.example.com/?reset=');

    const badToken = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token: '0'.repeat(64), newPassword: 'newpassword123' },
    });
    expect(badToken.statusCode).toBe(400);

    const weak = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, newPassword: 'short' },
    });
    expect(weak.statusCode).toBe(400);

    const reset = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, newPassword: 'newpassword123' },
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toEqual({ ok: true, revoked: 2 });

    const reuse = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, newPassword: 'anotherpassword123' },
    });
    expect(reuse.statusCode).toBe(400);

    for (const tokenValue of [registered.token, second.token]) {
      const me = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: bearer(tokenValue),
      });
      expect(me.statusCode).toBe(401);
    }

    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'reset@example.com', password: 'password123' },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'reset@example.com', password: 'newpassword123' },
    });
    expect(newLogin.statusCode).toBe(200);
    expect(newLogin.json().token).toBeTruthy();
  });

  it('rejects expired reset tokens', async () => {
    const user = await repo.createUser({
      email: 'expired@example.com',
      passwordHash: 'irrelevant',
    });
    await repo.createPasswordReset({
      userId: user.id,
      tokenHash: hashToken('expired-token-value-123456'),
      expiresAt: '2000-01-01T00:00:00.000Z',
    });
    const expired = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token: 'expired-token-value-123456', newPassword: 'newpassword123' },
    });
    expect(expired.statusCode).toBe(400);
  });

  it('rate limits forgot-password requests', async () => {
    const limitedRepo = new InMemoryRepository();
    const limitedApp = await buildApp({
      repo: limitedRepo,
      token: 'admin-token',
      webDir: null,
      authRateLimit: { max: 1 },
    });
    try {
      const first = await limitedApp.inject({
        method: 'POST',
        url: '/api/auth/forgot-password',
        payload: { email: 'nobody@example.com' },
      });
      expect(first.statusCode).toBe(200);
      const second = await limitedApp.inject({
        method: 'POST',
        url: '/api/auth/forgot-password',
        payload: { email: 'nobody@example.com' },
      });
      expect(second.statusCode).toBe(429);
      expect(second.headers['retry-after']).toBeTruthy();
    } finally {
      await limitedApp.close();
    }
  });
});
