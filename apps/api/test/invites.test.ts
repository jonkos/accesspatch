import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { InMemoryRepository } from '@accesspatch/store';
import { buildApp } from '../src/app.js';
import type { MailMessage } from '../src/mailer.js';
import { hashToken } from '../src/auth.js';

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('Project invitations', () => {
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

  it('invites a teammate, accepts the link, and updates project membership', async () => {
    const owner = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'invite-owner@example.com', password: 'password123', name: 'Owner' },
      })
    ).json();
    const project = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers: bearer(owner.token),
        payload: { name: 'Invite project' },
      })
    ).json();

    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/invites`,
      headers: bearer(owner.token),
      payload: { email: 'Teammate@Example.com', role: 'editor' },
    });
    expect(inviteRes.statusCode).toBe(201);
    const invite = inviteRes.json();
    expect(invite.email).toBe('teammate@example.com');
    expect(invite.role).toBe('editor');
    expect(invite.acceptedAt).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('teammate@example.com');
    expect(sent[0].subject).toContain('Invite project');
    expect(sent[0].text).toContain('invite-owner@example.com');
    const match = sent[0].text.match(/invite=([a-f0-9]+)/);
    expect(match).not.toBeNull();
    const token = match?.[1] as string;

    const teammate = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'teammate@example.com', password: 'password123', name: 'Teammate' },
      })
    ).json();
    const accepted = await app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: bearer(teammate.token),
      payload: { token },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({
      ok: true,
      projectId: project.id,
      projectName: 'Invite project',
      role: 'editor',
    });

    const teammateProjects = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: bearer(teammate.token),
    });
    expect(teammateProjects.json().map((item: { id: string }) => item.id)).toContain(project.id);
    const members = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/members`,
      headers: bearer(owner.token),
    });
    expect(members.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: 'teammate@example.com', role: 'editor' }),
      ]),
    );

    const reuse = await app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: bearer(teammate.token),
      payload: { token },
    });
    expect(reuse.statusCode).toBe(400);

    const alreadyMember = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/invites`,
      headers: bearer(owner.token),
      payload: { email: 'teammate@example.com', role: 'viewer' },
    });
    expect(alreadyMember.statusCode).toBe(409);

    const editorCannotInvite = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/invites`,
      headers: bearer(teammate.token),
      payload: { email: 'third@example.com', role: 'viewer' },
    });
    expect(editorCannotInvite.statusCode).toBe(403);

    const editorCanList = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/invites`,
      headers: bearer(teammate.token),
    });
    expect(editorCanList.statusCode).toBe(200);
    expect(editorCanList.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: invite.id, acceptedAt: expect.any(String) })]),
    );

    const secondInvite = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/invites`,
      headers: bearer(owner.token),
      payload: { email: 'revoked@example.com', role: 'viewer' },
    });
    expect(secondInvite.statusCode).toBe(201);
    const secondTokenMatch = sent[sent.length - 1].text.match(/invite=([a-f0-9]+)/);
    const secondToken = secondTokenMatch?.[1] as string;

    const revoked = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/invites/${secondInvite.json().id}`,
      headers: bearer(owner.token),
    });
    expect(revoked.statusCode).toBe(204);
    const revokedAgain = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${project.id}/invites/${secondInvite.json().id}`,
      headers: bearer(owner.token),
    });
    expect(revokedAgain.statusCode).toBe(404);

    const revokedUser = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'revoked@example.com', password: 'password123' },
      })
    ).json();
    const acceptRevoked = await app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: bearer(revokedUser.token),
      payload: { token: secondToken },
    });
    expect(acceptRevoked.statusCode).toBe(400);

    const thirdInvite = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/invites`,
      headers: bearer(owner.token),
      payload: { email: 'right@example.com', role: 'viewer' },
    });
    expect(thirdInvite.statusCode).toBe(201);
    const thirdTokenMatch = sent[sent.length - 1].text.match(/invite=([a-f0-9]+)/);
    const thirdToken = thirdTokenMatch?.[1] as string;
    const wrongUser = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'wrong@example.com', password: 'password123' },
      })
    ).json();
    const wrongEmail = await app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: bearer(wrongUser.token),
      payload: { token: thirdToken },
    });
    expect(wrongEmail.statusCode).toBe(403);

    const rightUser = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'right@example.com', password: 'password123' },
      })
    ).json();
    const acceptRight = await app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: bearer(rightUser.token),
      payload: { token: thirdToken },
    });
    expect(acceptRight.statusCode).toBe(200);

    const expiredUser = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'expired-invite@example.com', password: 'password123' },
      })
    ).json();
    await repo.createProjectInvite({
      projectId: project.id,
      email: 'expired-invite@example.com',
      role: 'viewer',
      tokenHash: hashToken('expired-invite-token-123456'),
      expiresAt: '2000-01-01T00:00:00.000Z',
    });
    const expired = await app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: bearer(expiredUser.token),
      payload: { token: 'expired-invite-token-123456' },
    });
    expect(expired.statusCode).toBe(400);

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/invites/accept',
      headers: bearer(owner.token),
      payload: { token: 'f'.repeat(64) },
    });
    expect(invalid.statusCode).toBe(400);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/audit?limit=100`,
      headers: bearer(owner.token),
    });
    expect(auditRes.statusCode).toBe(200);
    const actions = new Set(auditRes.json().map((event: { action: string }) => event.action));
    expect(actions.has('invite.created')).toBe(true);
    expect(actions.has('invite.accepted')).toBe(true);
    expect(actions.has('invite.revoked')).toBe(true);
  });
});
