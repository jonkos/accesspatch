import nodemailer from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export function createConsoleMailer(log: { info(message: string): void } = console): Mailer {
  return {
    async send(message) {
      log.info(`[mail] to=${message.to} subject=${message.subject}\n${message.text}`);
    },
  };
}

export function createResendMailer(options: {
  apiKey: string;
  from: string;
  fetchImpl?: typeof fetch;
}): Mailer {
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async send(message) {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: options.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Resend request failed (${res.status}) ${body.slice(0, 200)}`);
      }
    },
  };
}

export function createSmtpMailer(options: {
  host: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from: string;
}): Mailer {
  const transport = nodemailer.createTransport({
    host: options.host,
    port: options.port ?? 587,
    secure: options.secure ?? (options.port === 465),
    auth: options.user ? { user: options.user, pass: options.pass } : undefined,
  });
  return {
    async send(message) {
      await transport.sendMail({
        from: options.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    },
  };
}

export function createMailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer {
  const from = env.MAIL_FROM || 'AccessPatch <no-reply@accesspatch.local>';
  if (env.RESEND_API_KEY) {
    return createResendMailer({ apiKey: env.RESEND_API_KEY, from });
  }
  if (env.SMTP_HOST) {
    return createSmtpMailer({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ? Number(env.SMTP_PORT) : undefined,
      secure: env.SMTP_SECURE ? env.SMTP_SECURE === '1' : undefined,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      from,
    });
  }
  return createConsoleMailer();
}

export function passwordResetEmail(input: {
  to: string;
  name?: string | null;
  resetUrl: string;
  expiresInMinutes: number;
}): MailMessage {
  const greeting = input.name ? `Hi ${input.name},` : 'Hi,';
  const subject = 'Reset your AccessPatch password';
  const text = [
    greeting,
    '',
    'We received a request to reset the password for your AccessPatch account.',
    `Open this link within ${input.expiresInMinutes} minutes to choose a new password:`,
    input.resetUrl,
    '',
    'If you did not request this, ignore this email. Your password is unchanged.',
  ].join('\n');
  const html = [
    '<p>',
    escapeHtml(greeting),
    '</p>',
    '<p>We received a request to reset the password for your AccessPatch account.</p>',
    `<p>Open this link within ${input.expiresInMinutes} minutes to choose a new password:</p>`,
    `<p><a href="${escapeHtml(input.resetUrl)}">${escapeHtml(input.resetUrl)}</a></p>`,
    '<p>If you did not request this, ignore this email. Your password is unchanged.</p>',
  ].join('\n');
  return { to: input.to, subject, text, html };
}

export function projectInviteEmail(input: {
  to: string;
  projectName: string;
  role: string;
  inviterEmail?: string | null;
  inviteUrl: string;
  expiresInDays: number;
}): MailMessage {
  const subject = `You've been invited to ${input.projectName} on AccessPatch`;
  const inviter = input.inviterEmail ? `${input.inviterEmail} invited you` : 'You have been invited';
  const text = [
    'Hi,',
    '',
    `${inviter} to join the AccessPatch project "${input.projectName}" with the ${input.role} role.`,
    `Accept the invitation within ${input.expiresInDays} days:`,
    input.inviteUrl,
    '',
    'If you were not expecting this invitation, you can ignore this email.',
  ].join('\n');
  const html = [
    '<p>Hi,</p>',
    `<p>${escapeHtml(inviter)} to join the AccessPatch project <strong>${escapeHtml(input.projectName)}</strong> with the <strong>${escapeHtml(input.role)}</strong> role.</p>`,
    `<p>Accept the invitation within ${input.expiresInDays} days:</p>`,
    `<p><a href="${escapeHtml(input.inviteUrl)}">${escapeHtml(input.inviteUrl)}</a></p>`,
    '<p>If you were not expecting this invitation, you can ignore this email.</p>',
  ].join('\n');
  return { to: input.to, subject, text, html };
}

export interface DigestTargetLine {
  targetName: string;
  targetUrl: string;
  openIssues: number;
  newIssues: number;
  fixedIssues: number;
  regressedIssues: number;
}

export interface DigestEmailInput {
  to: string;
  projectName: string;
  frequency: string;
  since: string;
  targets: DigestTargetLine[];
  totalOpen: number;
  totalNew: number;
  totalFixed: number;
  totalRegressed: number;
  dashboardUrl: string;
}

export function digestEmail(input: DigestEmailInput): MailMessage {
  const subject = `AccessPatch ${input.frequency} digest — ${input.projectName}`;
  const lines = [
    `AccessPatch ${input.frequency} digest for ${input.projectName}`,
    `Window since ${input.since}`,
    '',
    `Totals: ${input.totalNew} new, ${input.totalFixed} fixed, ${input.totalRegressed} regressed, ${input.totalOpen} open`,
    '',
    ...(input.targets.length === 0
      ? ['No targets in this project yet.']
      : input.targets.flatMap((target) => [
          `${target.targetName} (${target.targetUrl})`,
          `  open: ${target.openIssues}, new: ${target.newIssues}, fixed: ${target.fixedIssues}, regressed: ${target.regressedIssues}`,
          '',
        ])),
    `Open the dashboard: ${input.dashboardUrl}`,
  ];
  const htmlRows =
    input.targets.length === 0
      ? '<p>No targets in this project yet.</p>'
      : `<table cellpadding="6" cellspacing="0" border="1">
          <thead><tr><th>Target</th><th>Open</th><th>New</th><th>Fixed</th><th>Regressed</th></tr></thead>
          <tbody>${input.targets
            .map(
              (target) =>
                `<tr><td>${escapeHtml(target.targetName)}<br><small>${escapeHtml(target.targetUrl)}</small></td><td>${target.openIssues}</td><td>${target.newIssues}</td><td>${target.fixedIssues}</td><td>${target.regressedIssues}</td></tr>`,
            )
            .join('')}</tbody>
        </table>`;
  const html = [
    `<p>AccessPatch ${escapeHtml(input.frequency)} digest for <strong>${escapeHtml(input.projectName)}</strong>.</p>`,
    `<p>Window since ${escapeHtml(input.since)}. Totals: <strong>${input.totalNew}</strong> new, <strong>${input.totalFixed}</strong> fixed, <strong>${input.totalRegressed}</strong> regressed, <strong>${input.totalOpen}</strong> open.</p>`,
    htmlRows,
    `<p><a href="${escapeHtml(input.dashboardUrl)}">Open the dashboard</a></p>`,
  ].join('\n');
  return { to: input.to, subject, text: lines.join('\n'), html };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
