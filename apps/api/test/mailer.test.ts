import { describe, it, expect } from 'vitest';
import {
  createConsoleMailer,
  createResendMailer,
  passwordResetEmail,
  projectInviteEmail,
} from '../src/mailer.js';

describe('Mailer', () => {
  it('sends a message through the Resend HTTP API', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response('{"id":"email_1"}', { status: 200 });
    }) as unknown as typeof fetch;

    const mailer = createResendMailer({
      apiKey: 're_test',
      from: 'AccessPatch <no-reply@example.com>',
      fetchImpl,
    });
    await mailer.send({
      to: 'user@example.com',
      subject: 'Subject',
      text: 'Plain',
      html: '<p>Html</p>',
    });

    expect(capturedUrl).toBe('https://api.resend.com/emails');
    expect(capturedInit?.method).toBe('POST');
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer re_test');
    const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
    expect(body.from).toBe('AccessPatch <no-reply@example.com>');
    expect(body.to).toEqual(['user@example.com']);
    expect(body.subject).toBe('Subject');
    expect(body.text).toBe('Plain');
    expect(body.html).toBe('<p>Html</p>');
  });

  it('surfaces Resend API errors', async () => {
    const fetchImpl = (async () =>
      new Response('invalid api key', { status: 401 })) as unknown as typeof fetch;
    const mailer = createResendMailer({
      apiKey: 'bad',
      from: 'AccessPatch <no-reply@example.com>',
      fetchImpl,
    });
    await expect(
      mailer.send({ to: 'user@example.com', subject: 's', text: 't', html: '<p>h</p>' }),
    ).rejects.toThrow(/Resend request failed \(401\)/);
  });

  it('builds a reset email with the link and recipient name', () => {
    const message = passwordResetEmail({
      to: 'user@example.com',
      name: 'Ada',
      resetUrl: 'https://app.example.com/?reset=abc&x=<tag>',
      expiresInMinutes: 30,
    });
    expect(message.to).toBe('user@example.com');
    expect(message.subject).toBe('Reset your AccessPatch password');
    expect(message.text).toContain('Hi Ada,');
    expect(message.text).toContain('https://app.example.com/?reset=abc&x=<tag>');
    expect(message.text).toContain('30 minutes');
    expect(message.html).toContain('https://app.example.com/?reset=abc&amp;x=&lt;tag&gt;');
  });

  it('builds a project invite email with inviter, role and link', () => {
    const message = projectInviteEmail({
      to: 'teammate@example.com',
      projectName: 'Northwind Store',
      role: 'editor',
      inviterEmail: 'owner@example.com',
      inviteUrl: 'https://app.example.com/?invite=abc123',
      expiresInDays: 7,
    });
    expect(message.to).toBe('teammate@example.com');
    expect(message.subject).toContain('Northwind Store');
    expect(message.text).toContain('owner@example.com invited you');
    expect(message.text).toContain('editor role');
    expect(message.text).toContain('7 days');
    expect(message.text).toContain('https://app.example.com/?invite=abc123');
    expect(message.html).toContain('Northwind Store');
  });

  it('logs messages with the console mailer', async () => {
    const logged: string[] = [];
    const mailer = createConsoleMailer({ info: (line: string) => logged.push(line) });
    await mailer.send({ to: 'user@example.com', subject: 'Hi', text: 'Body', html: '<p>Body</p>' });
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('user@example.com');
    expect(logged[0]).toContain('Body');
  });
});
