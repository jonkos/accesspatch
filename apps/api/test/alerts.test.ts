import { describe, it, expect } from 'vitest';
import { InMemoryRepository } from '@accesspatch/store';
import { notifyRegression } from '../src/alerts.js';
import type { MailMessage } from '../src/mailer.js';

describe('Regression alerts', () => {
  it('emails every project member only when issues regressed', async () => {
    const repo = new InMemoryRepository();
    const project = await repo.createProject('Acme');
    const user = await repo.createUser({
      email: 'owner@example.com',
      name: 'Owner',
      passwordHash: 'hash',
    });
    await repo.addProjectMember(project.id, user.id, 'owner');
    const target = await repo.createTarget({
      projectId: project.id,
      name: 'Main site',
      url: 'https://example.com',
    });
    const sent: MailMessage[] = [];
    const mailer = {
      send: async (message: MailMessage) => {
        sent.push(message);
      },
    };

    expect(
      await notifyRegression({ repo, mailer, target, regressed: 0, publicUrl: 'https://app.test' }),
    ).toBe(0);

    expect(
      await notifyRegression({ repo, mailer, target, regressed: 2, publicUrl: 'https://app.test' }),
    ).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('owner@example.com');
    expect(sent[0].subject).toContain('Main site');
    expect(sent[0].text).toContain('2 regressed issue(s)');
    expect(sent[0].text).toContain('https://app.test/');
  });
});
