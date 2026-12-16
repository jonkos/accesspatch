import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('User accounts and project access', () => {
  let repo: InMemoryRepository;
  let app: FastifyInstance;

  beforeAll(async () => {
    repo = new InMemoryRepository();
    app = await buildApp({ repo, token: 'admin-token', webDir: null });
  });

  afterAll(async () => {
    await app.close();
  });

  async function register(email: string): Promise<{ user: { id: string; email: string }; token: string }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email, password: 'password123', name: email.split('@')[0] },
    });
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  it('registers, logs in, returns me and logs out', async () => {
    const alice = await register('alice@example.com');

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: bearer(alice.token) });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe('alice@example.com');
    expect(me.json().user.id).toBe(alice.user.id);

    const dup = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'alice@example.com', password: 'password123' },
    });
    expect(dup.statusCode).toBe(409);

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'alice@example.com', password: 'password123' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().token).toBeTruthy();

    const bad = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'alice@example.com', password: 'wrong-password' },
    });
    expect(bad.statusCode).toBe(401);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: bearer(alice.token),
    });
    expect(logout.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: bearer(alice.token),
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('changes the password and rejects the old one afterwards', async () => {
    const user = await register('changer@example.com');

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: bearer(user.token),
      payload: { currentPassword: 'wrong-password', newPassword: 'newpassword123' },
    });
    expect(wrong.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: bearer(user.token),
      payload: { currentPassword: 'password123', newPassword: 'newpassword123' },
    });
    expect(ok.statusCode).toBe(200);

    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'changer@example.com', password: 'password123' },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'changer@example.com', password: 'newpassword123' },
    });
    expect(newLogin.statusCode).toBe(200);
  });

  it('rate limits repeated login attempts', async () => {
    const limitedRepo = new InMemoryRepository();
    const limitedApp = await buildApp({
      repo: limitedRepo,
      token: 'admin-token',
      webDir: null,
      authRateLimit: { windowMs: 60000, max: 2 },
    });

    try {
      await limitedApp.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'rl@example.com', password: 'password123' },
      });

      const first = await limitedApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'rl@example.com', password: 'wrong-password' },
      });
      const second = await limitedApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'rl@example.com', password: 'wrong-password' },
      });
      const third = await limitedApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'rl@example.com', password: 'wrong-password' },
      });

      expect(first.statusCode).toBe(401);
      expect(second.statusCode).toBe(401);
      expect(third.statusCode).toBe(429);
      expect(third.headers['retry-after']).toBeTruthy();
    } finally {
      await limitedApp.close();
    }
  });

  it('isolates projects per user and enforces roles', async () => {
    const alice = await register('owner@example.com');
    await register('other@example.com');
    const carol = await register('viewer@example.com');

    const created = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: bearer(alice.token),
      payload: { name: 'Alice team' },
    });
    expect(created.statusCode).toBe(201);
    const project = created.json();

    const bobToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'other@example.com', password: 'password123' },
      })
    ).json().token as string;

    const bobList = await app.inject({ method: 'GET', url: '/api/projects', headers: bearer(bobToken) });
    expect(bobList.json()).toEqual([]);
    const bobGet = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}`,
      headers: bearer(bobToken),
    });
    expect(bobGet.statusCode).toBe(403);

    const addViewer = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/members`,
      headers: bearer(alice.token),
      payload: { email: 'viewer@example.com', role: 'viewer' },
    });
    expect(addViewer.statusCode).toBe(201);

    const viewerGet = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}`,
      headers: bearer(carol.token),
    });
    expect(viewerGet.statusCode).toBe(200);

    const viewerCreate = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: bearer(carol.token),
      payload: { name: 'T', url: 'https://example.com' },
    });
    expect(viewerCreate.statusCode).toBe(403);

    await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/members`,
      headers: bearer(alice.token),
      payload: { email: 'other@example.com', role: 'editor' },
    });
    const bobCreate = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/targets`,
      headers: bearer(bobToken),
      payload: { name: 'Bob target', url: 'https://example.com' },
    });
    expect(bobCreate.statusCode).toBe(201);

    const bobDelete = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}`,
      headers: bearer(bobToken),
    });
    expect(bobDelete.statusCode).toBe(403);

    const bobProjects = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: bearer(bobToken),
    });
    expect(bobProjects.json().map((p: { id: string }) => p.id)).toContain(project.id);

    const adminList = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: bearer('admin-token'),
    });
    expect(adminList.json().length).toBeGreaterThanOrEqual(1);

    const owner = await repo.getUserByEmail('owner@example.com');
    const removeOwner = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/members/${owner!.id}`,
      headers: bearer(alice.token),
    });
    expect(removeOwner.statusCode).toBe(400);
  });
});
