import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('Account settings, sessions and usage', () => {
  let repo: InMemoryRepository;
  let app: FastifyInstance;

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({ repo, token: 'admin-token', webDir: null });
  });

  afterAll(async () => {
    await app.close();
  });

  it('updates profile, lists and revokes sessions, and revokes others on password change', async () => {
    const registered = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'sess@example.com', password: 'password123', name: 'Sess' },
      })
    ).json();
    const second = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'sess@example.com', password: 'password123' },
      })
    ).json();

    const renamed = await app.inject({
      method: 'PATCH',
      url: '/api/auth/me',
      headers: bearer(registered.token),
      payload: { name: 'Renamed' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().user.name).toBe('Renamed');

    const sessionsRes = await app.inject({
      method: 'GET',
      url: '/api/auth/sessions',
      headers: bearer(registered.token),
    });
    expect(sessionsRes.statusCode).toBe(200);
    const sessions = sessionsRes.json();
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((item: { current: boolean }) => item.current)).toHaveLength(1);

    const other = sessions.find((item: { current: boolean }) => !item.current);
    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/auth/sessions/${other.id}`,
      headers: bearer(registered.token),
    });
    expect(revoke.statusCode).toBe(204);

    const revokedCheck = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: bearer(second.token),
    });
    expect(revokedCheck.statusCode).toBe(401);

    const third = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'sess@example.com', password: 'password123' },
      })
    ).json();

    const change = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: bearer(registered.token),
      payload: { currentPassword: 'password123', newPassword: 'newpassword123' },
    });
    expect(change.statusCode).toBe(200);
    expect(change.json().revoked).toBe(1);

    const thirdAfter = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: bearer(third.token),
    });
    expect(thirdAfter.statusCode).toBe(401);

    const firstAfter = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: bearer(registered.token),
    });
    expect(firstAfter.statusCode).toBe(200);
  });

  it('reports project usage against plan limits', async () => {
    const user = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'usage@example.com', password: 'password123' },
      })
    ).json();

    const project = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: bearer(user.token),
        payload: { name: 'Usage' },
      })
    ).json();

    const target = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/targets`,
        headers: bearer(user.token),
        payload: { name: 'T', url: 'https://example.com' },
      })
    ).json();
    await repo.createScan(target.id);

    const usage = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/usage`,
      headers: bearer(user.token),
    });
    expect(usage.statusCode).toBe(200);
    expect(usage.json()).toEqual({
      plan: 'free',
      targets: { used: 1, limit: 1 },
      scans24h: { used: 1, limit: 5 },
    });
  });
});
