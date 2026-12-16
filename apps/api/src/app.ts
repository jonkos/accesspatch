import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import { randomBytes, randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import type { AuditActorType, Repository } from '@accesspatch/store';
import type { IssueStatus } from '@accesspatch/store';
import { generateReport } from '@accesspatch/report';
import {
  createOctokitClient,
  openFixPullRequest,
  verifyWebhookSignature,
  type GitHubClient,
} from '@accesspatch/github';
import {
  applyFixesToWordPress,
  type WordPressClient,
} from '@accesspatch/wordpress';
import {
  applyFixesToShopify,
  type ShopifyClient,
} from '@accesspatch/shopify';
import {
  applyFixesToGhost,
  type GhostClient,
} from '@accesspatch/ghost';
import {
  applyFixesToDrupal,
  type DrupalClient,
} from '@accesspatch/drupal';
import {
  isPaidPlan,
  scanLimit,
  scheduleAllowed,
  targetLimit,
  type BillingClient,
} from '@accesspatch/billing';
import { runScan } from './runner.js';
import { renderReportPdf } from './pdf.js';
import { sendProjectDigest } from './digest.js';
import { buildEvidencePack } from './evidence.js';
import {
  InvalidScanUrlError,
  ScanFetchError,
  scanPublicUrl,
} from './public-scan.js';
import { buildGrowthAnalytics } from './growth.js';
import {
  INVITE_TTL_MS,
  PASSWORD_RESET_TTL_MS,
  hashPassword,
  hashToken,
  inviteExpiry,
  newInviteToken,
  newPasswordResetToken,
  newSessionToken,
  passwordResetExpiry,
  sessionExpiry,
  verifyPassword,
  type AuthContext,
} from './auth.js';
import {
  createConsoleMailer,
  leadNotificationEmail,
  passwordResetEmail,
  projectInviteEmail,
  type Mailer,
} from './mailer.js';
import { FixedWindowRateLimiter } from './rate-limit.js';

export interface AppOptions {
  repo: Repository;
  token?: string;
  render?: boolean;
  webDir?: string | null;
  logger?: boolean;
  trustProxy?: boolean | string | string[];
  githubToken?: string;
  githubClient?: GitHubClient;
  githubWebhookSecret?: string;
  wordpressClient?: WordPressClient;
  shopifyClient?: ShopifyClient;
  ghostClient?: GhostClient;
  drupalClient?: DrupalClient;
  billingClient?: BillingClient;
  publicUrl?: string;
  allowRegistration?: boolean;
  authRateLimit?: { windowMs?: number; max?: number };
  mailer?: Mailer;
  leadNotificationEmails?: string[];
  passwordResetTtlMs?: number;
  inviteTtlMs?: number;
  publicScan?: {
    allowPrivateUrls?: boolean;
    rateLimit?: { windowMs?: number; max?: number };
    resultRateLimit?: { windowMs?: number; max?: number };
    leadRateLimit?: { windowMs?: number; max?: number };
    analyticsRateLimit?: { windowMs?: number; max?: number };
  };
}

const projectSchema = z.object({ name: z.string().min(1) });

const projectPatchSchema = z.object({
  name: z.string().min(1).optional(),
  brandName: z.string().min(1).nullable().optional(),
  brandColor: z.string().min(1).nullable().optional(),
  digestFrequency: z.enum(['off', 'daily', 'weekly']).optional(),
});

const checkoutSchema = z.object({ plan: z.enum(['pro', 'agency']) });

const targetSchema = z.object({
  name: z.string().min(1),
  url: z.string().url(),
  repoOwner: z.string().min(1).optional(),
  repoName: z.string().min(1).optional(),
  branch: z.string().min(1).optional(),
  schedule: z.enum(['manual', 'daily', 'weekly']).optional(),
});

const targetPatchSchema = targetSchema.partial();

const reportSchema = z.object({ standard: z.string().min(1).optional() });

const fixPatchSchema = z.object({
  status: z.enum(['proposed', 'pr_opened', 'merged', 'rejected', 'applied']).optional(),
  prUrl: z.string().url().nullable().optional(),
});

const issueStatusSchema = z.enum(['open', 'fixed', 'regressed']);

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

const profileSchema = z.object({ name: z.string().min(1).nullable().optional() });

const forgotPasswordSchema = z.object({ email: z.string().email() });

const resetPasswordSchema = z.object({
  token: z.string().min(16),
  newPassword: z.string().min(8),
});

const memberRoleSchema = z.enum(['owner', 'editor', 'viewer']);
const memberAddSchema = z.object({
  email: z.string().email(),
  role: memberRoleSchema.default('viewer'),
});
const memberPatchSchema = z.object({ role: memberRoleSchema });

const inviteSchema = z.object({
  email: z.string().email(),
  role: memberRoleSchema.default('viewer'),
});
const acceptInviteSchema = z.object({ token: z.string().min(16) });

const publicScanSchema = z.object({ url: z.string().url().max(2048) });

const publicLeadSchema = z.object({ email: z.string().email().max(254) });

const pageViewSchema = z.object({
  path: z.string().min(1).max(500).startsWith('/'),
  referrer: z.string().max(1000).nullable().optional(),
  site: z.string().min(1).max(40).optional(),
});

function badRequest(reply: FastifyReply, details: unknown) {
  return reply.code(400).send({ error: 'Invalid request', details });
}

async function recordAppliedFixes(repo: Repository, targetId: string): Promise<number> {
  const issues = await repo.listIssues(targetId, 'open');
  const existing = await repo.listFixes(targetId);
  const alreadyRecorded = new Set(existing.map((fix) => fix.issueId));
  let count = 0;
  for (const issue of issues) {
    if (!issue.fixable || alreadyRecorded.has(issue.id)) continue;
    await repo.createFix({
      issueId: issue.id,
      ruleId: issue.ruleId,
      status: 'applied',
    });
    count += 1;
  }
  return count;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
  });
  const { repo } = options;
  const mailer = options.mailer ?? createConsoleMailer();

  type AccessLevel = 'read' | 'write' | 'admin';
  const ACCESS_RANK: Record<'none' | AccessLevel, number> = {
    none: 0,
    read: 1,
    write: 2,
    admin: 3,
  };

  async function projectRole(
    auth: AuthContext | undefined,
    projectId: string,
  ): Promise<'none' | AccessLevel> {
    if (!auth || auth.kind === 'open' || auth.kind === 'admin') return 'admin';
    if (auth.kind !== 'user') return 'none';
    const member = await repo.getProjectMember(projectId, auth.userId);
    if (!member) return 'none';
    if (member.role === 'owner') return 'admin';
    if (member.role === 'editor') return 'write';
    return 'read';
  }

  async function checkAccess(
    request: FastifyRequest,
    reply: FastifyReply,
    projectId: string,
    needed: AccessLevel,
  ): Promise<boolean> {
    const role = await projectRole(request.auth, projectId);
    if (ACCESS_RANK[role] >= ACCESS_RANK[needed]) return false;
    reply.code(403).send({ error: 'Forbidden' });
    return true;
  }

  async function userTargetIds(auth: AuthContext | undefined): Promise<string[] | null> {
    if (!auth || auth.kind !== 'user') return null;
    const projects = await repo.listProjectsForUser(auth.userId);
    const ids: string[] = [];
    for (const project of projects) {
      const targets = await repo.listTargets(project.id);
      for (const target of targets) ids.push(target.id);
    }
    return ids;
  }

  const authLimiter = new FixedWindowRateLimiter({
    windowMs: options.authRateLimit?.windowMs ?? 10 * 60 * 1000,
    max: options.authRateLimit?.max ?? 30,
  });

  const publicScanLimiter = new FixedWindowRateLimiter({
    windowMs: options.publicScan?.rateLimit?.windowMs ?? 10 * 60 * 1000,
    max: options.publicScan?.rateLimit?.max ?? 5,
  });
  const publicResultLimiter = new FixedWindowRateLimiter({
    windowMs: options.publicScan?.resultRateLimit?.windowMs ?? 10 * 60 * 1000,
    max: options.publicScan?.resultRateLimit?.max ?? 60,
  });
  const publicLeadLimiter = new FixedWindowRateLimiter({
    windowMs: options.publicScan?.leadRateLimit?.windowMs ?? 10 * 60 * 1000,
    max: options.publicScan?.leadRateLimit?.max ?? 5,
  });
  const analyticsLimiter = new FixedWindowRateLimiter({
    windowMs: options.publicScan?.analyticsRateLimit?.windowMs ?? 10 * 60 * 1000,
    max: options.publicScan?.analyticsRateLimit?.max ?? 120,
  });

  function applyRateLimit(
    limiter: FixedWindowRateLimiter,
    keyPrefix: string,
    request: FastifyRequest,
    reply: FastifyReply,
    message: string,
  ): boolean {
    const result = limiter.check(`${keyPrefix}:${request.ip}`);
    if (result.allowed) return false;
    reply.header('retry-after', String(result.retryAfterSeconds ?? 60));
    reply.code(429).send({ error: message });
    return true;
  }

  function rateLimitPublicScan(request: FastifyRequest, reply: FastifyReply): boolean {
    return applyRateLimit(
      publicScanLimiter,
      'public-scan',
      request,
      reply,
      'Too many scans. Try again later.',
    );
  }

  function rateLimitAuth(request: FastifyRequest, reply: FastifyReply): boolean {
    const result = authLimiter.check(`${request.url.split('?')[0]}:${request.ip}`);
    if (result.allowed) return false;
    reply.header('retry-after', String(result.retryAfterSeconds ?? 60));
    reply.code(429).send({ error: 'Too many attempts. Try again later.' });
    return true;
  }

  function auditActor(auth: AuthContext | undefined): {
    actorType: AuditActorType;
    actorId: string | null;
    actorEmail: string | null;
  } {
    if (auth?.kind === 'user') {
      return { actorType: 'user', actorId: auth.userId, actorEmail: auth.email };
    }
    if (auth?.kind === 'admin') {
      return { actorType: 'admin', actorId: null, actorEmail: null };
    }
    return { actorType: 'system', actorId: null, actorEmail: null };
  }

  async function recordAudit(
    request: FastifyRequest,
    projectId: string,
    action: string,
    entityType: string | null = null,
    entityId: string | null = null,
    metadata: Record<string, unknown> | null = null,
  ): Promise<void> {
    await repo.createAuditEvent({
      projectId,
      ...auditActor(request.auth),
      action,
      entityType,
      entityId,
      metadata,
    });
  }

  async function recordSystemAudit(
    projectId: string,
    action: string,
    entityType: string | null = null,
    entityId: string | null = null,
    metadata: Record<string, unknown> | null = null,
  ): Promise<void> {
    await repo.createAuditEvent({
      projectId,
      actorType: 'system',
      actorId: null,
      actorEmail: null,
      action,
      entityType,
      entityId,
      metadata,
    });
  }

  // Keep the raw body so GitHub webhook signatures can be verified.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    (request as unknown as { rawBody?: string }).rawBody = raw;
    if (!raw) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(cors, { origin: true });

  const token = options.token;
  app.addHook('preHandler', async (request, reply) => {
    const url = request.url;
    if (!url.startsWith('/api/')) {
      request.auth = { kind: 'anonymous' };
      return;
    }

    const authHeader = request.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length)
      : undefined;
    const apiKey =
      typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : undefined;
    const provided = bearer ?? apiKey;

    if (token && provided === token) {
      request.auth = { kind: 'admin' };
      return;
    }

    if (provided) {
      const tokenHash = hashToken(provided);
      const session = await repo.getSessionByTokenHash(tokenHash, new Date().toISOString());
      if (session) {
        request.auth = {
          kind: 'user',
          userId: session.user.id,
          email: session.user.email,
          name: session.user.name,
          sessionId: session.session.id,
          tokenHash,
        };
        return;
      }
    }

    const isPublicApi =
      url.startsWith('/api/health') ||
      url.startsWith('/api/github/webhook') ||
      url.startsWith('/api/stripe/webhook') ||
      url.startsWith('/api/creem/webhook') ||
      url.startsWith('/api/auth/register') ||
      url.startsWith('/api/auth/login') ||
      url.startsWith('/api/auth/forgot-password') ||
      url.startsWith('/api/auth/reset-password') ||
      url.startsWith('/api/public/scan') ||
      url.startsWith('/api/public/analytics/pageview');

    if (isPublicApi) {
      request.auth = { kind: 'anonymous' };
      return;
    }

    if (!token) {
      request.auth = { kind: 'open' };
      return;
    }

    return reply.code(401).send({ error: 'Unauthorized' });
  });

  app.get('/api/health', async () => ({ ok: true }));

  app.post<{ Body: unknown }>('/api/public/scan', async (request, reply) => {
    if (rateLimitPublicScan(request, reply)) return;
    const parsed = publicScanSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    try {
      const result = await scanPublicUrl(parsed.data.url, {
        allowPrivate: options.publicScan?.allowPrivateUrls,
      });
      const shareToken = randomBytes(24).toString('hex');
      await repo.createPublicScan({
        shareToken,
        url: result.url,
        hostname: new URL(result.url).hostname,
        result: result as unknown as Record<string, unknown>,
      });
      return { ...result, shareToken };
    } catch (err) {
      if (err instanceof InvalidScanUrlError) {
        return reply.code(400).send({ error: err.message });
      }
      if (err instanceof ScanFetchError) {
        return reply.code(502).send({ error: err.message });
      }
      return reply.code(500).send({ error: 'Scan failed' });
    }
  });

  app.get<{ Params: { token: string } }>('/api/public/scan/:token', async (request, reply) => {
    if (
      applyRateLimit(
        publicResultLimiter,
        'public-result',
        request,
        reply,
        'Too many requests. Try again later.',
      )
    ) {
      return;
    }
    const record = await repo.getPublicScanByShareToken(request.params.token);
    if (!record) return reply.code(404).send({ error: 'Scan result not found' });
    return { ...record.result, shareToken: record.shareToken };
  });

  app.post<{ Params: { token: string }; Body: unknown }>(
    '/api/public/scan/:token/email',
    async (request, reply) => {
      if (
        applyRateLimit(
          publicLeadLimiter,
          'public-lead',
          request,
          reply,
          'Too many requests. Try again later.',
        )
      ) {
        return;
      }
      const parsed = publicLeadSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const leadEmail = parsed.data.email.trim().toLowerCase();
      const record = await repo.getPublicScanByShareToken(request.params.token);
      if (!record) return reply.code(404).send({ error: 'Scan result not found' });
      const saved = await repo.setPublicScanLead(request.params.token, leadEmail);
      if (!saved) return reply.code(404).send({ error: 'Scan result not found' });

      const recipients = options.leadNotificationEmails ?? [];
      if (recipients.length > 0) {
        const base = (
          options.publicUrl ?? `${request.protocol}://${request.host}`
        ).replace(/\/+$/, '');
        const result = record.result as {
          totalIssues?: unknown;
          fixableIssues?: unknown;
          scannedAt?: unknown;
        };
        for (const to of recipients) {
          try {
            await mailer.send(
              leadNotificationEmail({
                to,
                leadEmail,
                url: record.url,
                shareUrl: `${base}/scan/${record.shareToken}`,
                dashboardUrl: `${base}/admin`,
                totalIssues:
                  typeof result.totalIssues === 'number' ? result.totalIssues : undefined,
                fixableIssues:
                  typeof result.fixableIssues === 'number' ? result.fixableIssues : undefined,
                scannedAt: typeof result.scannedAt === 'string' ? result.scannedAt : undefined,
              }),
            );
          } catch (err) {
            request.log.error({ err }, 'Failed to send public scan lead notification');
          }
        }
      }
      return { ok: true };
    },
  );

  app.post<{ Body: unknown }>('/api/public/analytics/pageview', async (request, reply) => {
    if (
      applyRateLimit(
        analyticsLimiter,
        'public-analytics',
        request,
        reply,
        'Too many requests. Try again later.',
      )
    ) {
      return;
    }
    const parsed = pageViewSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    await repo.createPageView({
      site: parsed.data.site ?? 'website',
      path: parsed.data.path,
      referrer: parsed.data.referrer ?? null,
    });
    return reply.code(204).send();
  });

  app.get<{ Querystring: { days?: string } }>('/api/admin/analytics', async (request, reply) => {
    if (request.auth?.kind !== 'admin' && request.auth?.kind !== 'open') {
      return reply.code(403).send({ error: 'Admin token required' });
    }
    const rawDays = Number(request.query.days ?? 30);
    const days = Number.isFinite(rawDays) ? Math.min(Math.max(Math.trunc(rawDays), 1), 365) : 30;
    return buildGrowthAnalytics(repo, days);
  });

  app.get('/api/admin/users', async (request, reply) => {
    if (request.auth?.kind !== 'admin' && request.auth?.kind !== 'open') {
      return reply.code(403).send({ error: 'Admin token required' });
    }
    return repo.listUsers();
  });

  function csvCell(value: unknown): string {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }

  app.get('/api/admin/leads.csv', async (request, reply) => {
    if (request.auth?.kind !== 'admin' && request.auth?.kind !== 'open') {
      return reply.code(403).send({ error: 'Admin token required' });
    }
    const scans = await repo.listPublicScans(new Date(0).toISOString());
    const base = (
      options.publicUrl ?? `${request.protocol}://${request.host}`
    ).replace(/\/+$/, '');
    const rows = scans.filter((scan) => Boolean(scan.leadEmail));
    const header = [
      'created_at',
      'lead_email',
      'url',
      'hostname',
      'total_issues',
      'fixable_issues',
      'share_url',
    ];
    const lines = rows.map((scan) => {
      const result = scan.result as { totalIssues?: unknown; fixableIssues?: unknown };
      return [
        scan.createdAt,
        scan.leadEmail,
        scan.url,
        scan.hostname,
        typeof result.totalIssues === 'number' ? result.totalIssues : '',
        typeof result.fixableIssues === 'number' ? result.fixableIssues : '',
        `${base}/scan/${scan.shareToken}`,
      ]
        .map(csvCell)
        .join(',');
    });
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header('content-disposition', 'attachment; filename="accesspatch-leads.csv"');
    return reply.send([header.join(','), ...lines].join('\n') + '\n');
  });

  // Auth
  app.post<{ Body: unknown }>('/api/auth/register', async (request, reply) => {
    if (rateLimitAuth(request, reply)) return;
    if (options.allowRegistration === false) {
      return reply.code(403).send({ error: 'Registration is disabled' });
    }
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await repo.getUserByEmail(email);
    if (existing) return reply.code(409).send({ error: 'Email is already registered' });

    const user = await repo.createUser({
      email,
      name: parsed.data.name ?? null,
      passwordHash: hashPassword(parsed.data.password),
    });
    const tokenValue = newSessionToken();
    await repo.createSession({
      userId: user.id,
      tokenHash: hashToken(tokenValue),
      expiresAt: sessionExpiry(),
    });
    return reply.code(201).send({ user, token: tokenValue });
  });

  app.post<{ Body: unknown }>('/api/auth/login', async (request, reply) => {
    if (rateLimitAuth(request, reply)) return;
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const email = parsed.data.email.trim().toLowerCase();
    const record = await repo.getUserByEmail(email);
    if (!record || !verifyPassword(parsed.data.password, record.passwordHash)) {
      return reply.code(401).send({ error: 'Invalid email or password' });
    }
    const user = {
      id: record.id,
      email: record.email,
      name: record.name,
      createdAt: record.createdAt,
    };
    const tokenValue = newSessionToken();
    await repo.createSession({
      userId: user.id,
      tokenHash: hashToken(tokenValue),
      expiresAt: sessionExpiry(),
    });
    return { user, token: tokenValue };
  });

  app.post<{ Body: unknown }>('/api/auth/forgot-password', async (request, reply) => {
    if (rateLimitAuth(request, reply)) return;
    const parsed = forgotPasswordSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const email = parsed.data.email.trim().toLowerCase();
    const record = await repo.getUserByEmail(email);
    if (record) {
      const tokenValue = newPasswordResetToken();
      const ttlMs = options.passwordResetTtlMs ?? PASSWORD_RESET_TTL_MS;
      await repo.createPasswordReset({
        userId: record.id,
        tokenHash: hashToken(tokenValue),
        expiresAt:
          options.passwordResetTtlMs === undefined
            ? passwordResetExpiry()
            : new Date(Date.now() + ttlMs).toISOString(),
      });
      const base = (
        options.publicUrl ?? `${request.protocol}://${request.host}`
      ).replace(/\/+$/, '');
      const resetUrl = `${base}/?reset=${encodeURIComponent(tokenValue)}`;
      const message = passwordResetEmail({
        to: record.email,
        name: record.name,
        resetUrl,
        expiresInMinutes: Math.max(1, Math.round(ttlMs / 60000)),
      });
      try {
        await mailer.send(message);
      } catch (err) {
        request.log.error({ err }, 'Failed to send password reset email');
      }
    }
    return { ok: true };
  });

  app.post<{ Body: unknown }>('/api/auth/reset-password', async (request, reply) => {
    if (rateLimitAuth(request, reply)) return;
    const parsed = resetPasswordSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const userId = await repo.consumePasswordReset(
      hashToken(parsed.data.token.trim()),
      new Date().toISOString(),
    );
    if (!userId) {
      return reply.code(400).send({ error: 'Reset link is invalid or expired' });
    }
    await repo.updateUserPassword(userId, hashPassword(parsed.data.newPassword));
    const revoked = await repo.deleteSessionsForUser(userId);
    return { ok: true, revoked };
  });

  app.post('/api/auth/logout', async (request) => {
    const authHeader = request.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length)
      : undefined;
    const apiKey =
      typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : undefined;
    const provided = bearer ?? apiKey;
    if (provided) await repo.deleteSession(hashToken(provided));
    return { ok: true };
  });

  app.get('/api/auth/me', async (request) => {
    const auth = request.auth;
    if (!auth || auth.kind === 'open' || auth.kind === 'anonymous') return { kind: 'open' };
    if (auth.kind === 'admin') return { kind: 'admin' };
    return { kind: 'user', user: { id: auth.userId, email: auth.email, name: auth.name } };
  });

  app.patch<{ Body: unknown }>('/api/auth/me', async (request, reply) => {
    if (request.auth?.kind !== 'user') {
      return reply.code(400).send({ error: 'Only user sessions can update the profile' });
    }
    const parsed = profileSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const user = await repo.updateUserProfile(request.auth.userId, { name: parsed.data.name });
    if (!user) return reply.code(404).send({ error: 'User not found' });
    return { user };
  });

  app.get('/api/auth/sessions', async (request, reply) => {
    if (request.auth?.kind !== 'user') {
      return reply.code(400).send({ error: 'Only user sessions can list sessions' });
    }
    const sessions = await repo.listSessionsForUser(
      request.auth.userId,
      new Date().toISOString(),
    );
    return sessions.map((session) => ({
      id: session.id,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      current: session.id === (request.auth as { sessionId: string }).sessionId,
    }));
  });

  app.delete('/api/auth/sessions', async (request, reply) => {
    if (request.auth?.kind !== 'user') {
      return reply.code(400).send({ error: 'Only user sessions can revoke sessions' });
    }
    const revoked = await repo.deleteOtherSessions(
      request.auth.userId,
      request.auth.tokenHash,
    );
    return { revoked };
  });

  app.delete<{ Params: { id: string } }>('/api/auth/sessions/:id', async (request, reply) => {
    if (request.auth?.kind !== 'user') {
      return reply.code(400).send({ error: 'Only user sessions can revoke sessions' });
    }
    const removed = await repo.deleteSessionById(request.auth.userId, request.params.id);
    if (!removed) return reply.code(404).send({ error: 'Session not found' });
    return reply.code(204).send();
  });

  app.post<{ Body: unknown }>('/api/auth/password', async (request, reply) => {
    if (request.auth?.kind !== 'user') {
      return reply.code(400).send({ error: 'Only user sessions can change the password' });
    }
    const parsed = passwordSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const record = await repo.getUserByEmail(request.auth.email);
    if (!record || !verifyPassword(parsed.data.currentPassword, record.passwordHash)) {
      return reply.code(401).send({ error: 'Current password is incorrect' });
    }
    await repo.updateUserPassword(record.id, hashPassword(parsed.data.newPassword));
    const revoked = await repo.deleteOtherSessions(record.id, request.auth.tokenHash);
    return { ok: true, revoked };
  });

  // Projects
  app.get('/api/projects', async (request) => {
    const auth = request.auth;
    if (auth?.kind === 'user') return repo.listProjectsForUser(auth.userId);
    return repo.listProjects();
  });

  app.post<{ Body: unknown }>('/api/projects', async (request, reply) => {
    const parsed = projectSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const project = await repo.createProject(parsed.data.name);
    if (request.auth?.kind === 'user') {
      await repo.addProjectMember(project.id, request.auth.userId, 'owner');
    }
    await recordAudit(request, project.id, 'project.created', 'project', project.id, {
      name: project.name,
    });
    return reply.code(201).send(project);
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const project = await repo.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Project not found' });
    const denied = await checkAccess(request, reply, project.id, 'read');
    if (denied) return;
    return project;
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id',
    async (request, reply) => {
      const parsed = projectPatchSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const existing = await repo.getProject(request.params.id);
      if (!existing) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, existing.id, 'admin');
      if (denied) return;
      const project = await repo.updateProject(existing.id, parsed.data);
      if (project) {
        await recordAudit(request, project.id, 'project.updated', 'project', project.id, {
          fields: Object.keys(parsed.data),
          brandName: project.brandName,
          brandColor: project.brandColor,
          digestFrequency: project.digestFrequency,
        });
      }
      return project;
    },
  );

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const existing = await repo.getProject(request.params.id);
    if (!existing) return reply.code(404).send({ error: 'Project not found' });
    const denied = await checkAccess(request, reply, existing.id, 'admin');
    if (denied) return;
    await repo.deleteProject(existing.id);
    return reply.code(204).send();
  });

  // Project members
  app.get<{ Params: { id: string } }>('/api/projects/:id/members', async (request, reply) => {
    const project = await repo.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Project not found' });
    const denied = await checkAccess(request, reply, project.id, 'read');
    if (denied) return;
    return repo.listProjectMembers(project.id);
  });

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/members',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'admin');
      if (denied) return;
      const parsed = memberAddSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const email = parsed.data.email.trim().toLowerCase();
      const user = await repo.getUserByEmail(email);
      if (!user) return reply.code(404).send({ error: 'No user with that email' });
      const member = await repo.addProjectMember(project.id, user.id, parsed.data.role);
      await recordAudit(request, project.id, 'member.added', 'user', user.id, {
        email: user.email,
        role: member.role,
      });
      return reply.code(201).send(member);
    },
  );

  app.patch<{ Params: { id: string; userId: string }; Body: unknown }>(
    '/api/projects/:id/members/:userId',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'admin');
      if (denied) return;
      const parsed = memberPatchSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const targetMember = await repo.getProjectMember(project.id, request.params.userId);
      if (!targetMember) return reply.code(404).send({ error: 'Member not found' });
      if (targetMember.role === 'owner' && parsed.data.role !== 'owner') {
        const members = await repo.listProjectMembers(project.id);
        if (members.filter((member) => member.role === 'owner').length <= 1) {
          return reply.code(400).send({ error: 'A project must keep at least one owner' });
        }
      }
      const member = await repo.updateProjectMember(
        project.id,
        request.params.userId,
        parsed.data.role,
      );
      if (member) {
        await recordAudit(request, project.id, 'member.updated', 'user', member.userId, {
          email: member.email,
          role: member.role,
        });
      }
      return member;
    },
  );

  app.delete<{ Params: { id: string; userId: string } }>(
    '/api/projects/:id/members/:userId',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'admin');
      if (denied) return;
      const targetMember = await repo.getProjectMember(project.id, request.params.userId);
      if (!targetMember) return reply.code(404).send({ error: 'Member not found' });
      if (targetMember.role === 'owner') {
        const members = await repo.listProjectMembers(project.id);
        if (members.filter((member) => member.role === 'owner').length <= 1) {
          return reply.code(400).send({ error: 'A project must keep at least one owner' });
        }
      }
      await repo.removeProjectMember(project.id, request.params.userId);
      await recordAudit(request, project.id, 'member.removed', 'user', targetMember.userId, {
        email: targetMember.email,
        role: targetMember.role,
      });
      return reply.code(204).send();
    },
  );

  // Project invitations
  app.get<{ Params: { id: string } }>('/api/projects/:id/invites', async (request, reply) => {
    const project = await repo.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Project not found' });
    const denied = await checkAccess(request, reply, project.id, 'read');
    if (denied) return;
    return repo.listProjectInvites(project.id);
  });

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/invites',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'admin');
      if (denied) return;
      const parsed = inviteSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const email = parsed.data.email.trim().toLowerCase();
      const existingUser = await repo.getUserByEmail(email);
      if (existingUser) {
        const member = await repo.getProjectMember(project.id, existingUser.id);
        if (member) return reply.code(409).send({ error: 'Already a member' });
      }

      const tokenValue = newInviteToken();
      const ttlMs = options.inviteTtlMs ?? INVITE_TTL_MS;
      const invite = await repo.createProjectInvite({
        projectId: project.id,
        email,
        role: parsed.data.role,
        tokenHash: hashToken(tokenValue),
        expiresAt:
          options.inviteTtlMs === undefined
            ? inviteExpiry()
            : new Date(Date.now() + ttlMs).toISOString(),
        invitedBy: request.auth?.kind === 'user' ? request.auth.userId : null,
      });
      const base = (
        options.publicUrl ?? `${request.protocol}://${request.host}`
      ).replace(/\/+$/, '');
      const inviteUrl = `${base}/?invite=${encodeURIComponent(tokenValue)}`;
      const message = projectInviteEmail({
        to: email,
        projectName: project.name,
        role: invite.role,
        inviterEmail: request.auth?.kind === 'user' ? request.auth.email : null,
        inviteUrl,
        expiresInDays: Math.max(1, Math.round(ttlMs / 86400000)),
      });
      try {
        await mailer.send(message);
      } catch (err) {
        request.log.error({ err }, 'Failed to send project invite email');
      }
      await recordAudit(request, project.id, 'invite.created', 'invite', invite.id, {
        email,
        role: invite.role,
      });
      return reply.code(201).send(invite);
    },
  );

  app.delete<{ Params: { id: string; inviteId: string } }>(
    '/api/projects/:id/invites/:inviteId',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'admin');
      if (denied) return;
      const invites = await repo.listProjectInvites(project.id);
      const targetInvite = invites.find((invite) => invite.id === request.params.inviteId);
      if (!targetInvite) return reply.code(404).send({ error: 'Invite not found' });
      const revoked = await repo.revokeProjectInvite(project.id, targetInvite.id);
      if (!revoked) {
        return reply.code(404).send({ error: 'Invite not found or already handled' });
      }
      await recordAudit(request, project.id, 'invite.revoked', 'invite', targetInvite.id, {
        email: targetInvite.email,
        role: targetInvite.role,
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Body: unknown }>('/api/invites/accept', async (request, reply) => {
    if (request.auth?.kind !== 'user') {
      return reply.code(400).send({ error: 'Only user sessions can accept invitations' });
    }
    const parsed = acceptInviteSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const tokenHash = hashToken(parsed.data.token.trim());
    const now = new Date().toISOString();
    const pending = await repo.getProjectInviteByTokenHash(tokenHash, now);
    if (!pending) {
      return reply.code(400).send({ error: 'Invitation is invalid, expired, or already used' });
    }
    if (pending.email.toLowerCase() !== request.auth.email.toLowerCase()) {
      return reply
        .code(403)
        .send({ error: 'This invitation was sent to a different email address' });
    }
    const invite = await repo.acceptProjectInvite(tokenHash, now);
    if (!invite) {
      return reply.code(400).send({ error: 'Invitation is invalid, expired, or already used' });
    }
    const existing = await repo.getProjectMember(invite.projectId, request.auth.userId);
    const member =
      existing ??
      (await repo.addProjectMember(invite.projectId, request.auth.userId, invite.role));
    const project = await repo.getProject(invite.projectId);
    await recordAudit(request, invite.projectId, 'invite.accepted', 'invite', invite.id, {
      email: invite.email,
      role: member.role,
    });
    return {
      ok: true,
      projectId: invite.projectId,
      projectName: project?.name ?? null,
      role: member.role,
    };
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/usage', async (request, reply) => {
    const project = await repo.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Project not found' });
    const denied = await checkAccess(request, reply, project.id, 'read');
    if (denied) return;
    const targets = await repo.listTargets(project.id);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const scans24h = await repo.countScansForProjectSince(project.id, since);
    return {
      plan: project.plan,
      targets: { used: targets.length, limit: targetLimit(project.plan) },
      scans24h: { used: scans24h, limit: scanLimit(project.plan) },
    };
  });

  app.get<{ Params: { id: string }; Querystring: { limit?: string; offset?: string } }>(
    '/api/projects/:id/audit',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'read');
      if (denied) return;
      const limitRaw = Number(request.query.limit ?? 50);
      const offsetRaw = Number(request.query.offset ?? 0);
      const limit = Number.isFinite(limitRaw)
        ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100)
        : 50;
      const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;
      return repo.listAuditEvents(project.id, { limit, offset });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/projects/:id/evidence',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'read');
      if (denied) return;
      const pack = await buildEvidencePack(repo, project);
      await recordAudit(request, project.id, 'evidence.exported', 'project', project.id, {
        filename: pack.filename,
        reports: pack.manifest.counts.reports,
        scans: pack.manifest.counts.scans,
        issues: pack.manifest.counts.issues,
        auditEvents: pack.manifest.counts.auditEvents,
      });
      return reply
        .type('application/zip')
        .header('content-disposition', `attachment; filename="${pack.filename}"`)
        .header('cache-control', 'no-store')
        .send(Buffer.from(pack.zip));
    },
  );

  app.post<{ Params: { id: string } }>('/api/projects/:id/digest', async (request, reply) => {
    const project = await repo.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Project not found' });
    const denied = await checkAccess(request, reply, project.id, 'admin');
    if (denied) return;
    const result = await sendProjectDigest({
      repo,
      mailer,
      project,
      force: true,
      publicUrl: options.publicUrl,
    });
    await recordAudit(request, project.id, 'digest.sent', 'project', project.id, {
      frequency: project.digestFrequency,
      recipients: result.sent,
      failed: result.failed,
      newIssues: result.summary.totalNew,
      fixedIssues: result.summary.totalFixed,
      regressedIssues: result.summary.totalRegressed,
      openIssues: result.summary.totalOpen,
      manual: true,
    });
    return { sent: result.sent, failed: result.failed, summary: result.summary };
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/targets', async (request, reply) => {
    const project = await repo.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Project not found' });
    const denied = await checkAccess(request, reply, project.id, 'read');
    if (denied) return;
    return repo.listTargets(project.id);
  });

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/targets',
    async (request, reply) => {
      const parsed = targetSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'write');
      if (denied) return;

      const existingTargets = await repo.listTargets(project.id);
      const limit = targetLimit(project.plan);
      if (existingTargets.length >= limit) {
        return reply.code(403).send({
          error: `Plan limit reached: the ${project.plan} plan allows ${limit} target(s). Upgrade to add more.`,
          plan: project.plan,
          limit,
        });
      }

      const schedule = parsed.data.schedule ?? 'manual';
      if (!scheduleAllowed(project.plan, schedule)) {
        return reply.code(403).send({
          error: `The ${project.plan} plan does not allow a ${schedule} schedule. Upgrade to enable scheduled scans.`,
        });
      }

      const target = await repo.createTarget({
        projectId: project.id,
        name: parsed.data.name,
        url: parsed.data.url,
        repoOwner: parsed.data.repoOwner,
        repoName: parsed.data.repoName,
        branch: parsed.data.branch,
        schedule,
      });
      await recordAudit(request, project.id, 'target.created', 'target', target.id, {
        name: target.name,
        url: target.url,
        schedule: target.schedule,
      });
      return reply.code(201).send(target);
    },
  );

  // Targets
  app.get<{ Params: { id: string } }>('/api/targets/:id', async (request, reply) => {
    const target = await repo.getTarget(request.params.id);
    if (!target) return reply.code(404).send({ error: 'Target not found' });
    const denied = await checkAccess(request, reply, target.projectId, 'read');
    if (denied) return;
    return target;
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    '/api/targets/:id',
    async (request, reply) => {
      const parsed = targetPatchSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const existing = await repo.getTarget(request.params.id);
      if (!existing) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, existing.projectId, 'write');
      if (denied) return;

      if (parsed.data.schedule) {
        const project = await repo.getProject(existing.projectId);
        const plan = project?.plan ?? 'free';
        if (!scheduleAllowed(plan, parsed.data.schedule)) {
          return reply.code(403).send({
            error: `The ${plan} plan does not allow a ${parsed.data.schedule} schedule. Upgrade to enable scheduled scans.`,
          });
        }
      }

      const target = await repo.updateTarget(request.params.id, parsed.data);
      if (target) {
        await recordAudit(request, existing.projectId, 'target.updated', 'target', target.id, {
          fields: Object.keys(parsed.data),
          schedule: target.schedule,
        });
      }
      return target;
    },
  );

  app.delete<{ Params: { id: string } }>('/api/targets/:id', async (request, reply) => {
    const existing = await repo.getTarget(request.params.id);
    if (!existing) return reply.code(404).send({ error: 'Target not found' });
    const denied = await checkAccess(request, reply, existing.projectId, 'write');
    if (denied) return;
    await repo.deleteTarget(existing.id);
    await recordAudit(request, existing.projectId, 'target.deleted', 'target', existing.id, {
      name: existing.name,
      url: existing.url,
    });
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>('/api/targets/:id/scan', async (request, reply) => {
    const target = await repo.getTarget(request.params.id);
    if (!target) return reply.code(404).send({ error: 'Target not found' });
    const denied = await checkAccess(request, reply, target.projectId, 'write');
    if (denied) return;

    const project = await repo.getProject(target.projectId);
    const plan = project?.plan ?? 'free';
    const limit = scanLimit(plan);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const used = await repo.countScansForProjectSince(target.projectId, since);
    if (used >= limit) {
      return reply.code(429).send({
        error: `Daily scan limit reached for the ${plan} plan (${limit} scans per 24h). Upgrade for more.`,
        plan,
        limit,
      });
    }

    try {
      const result = await runScan({
        repo,
        target,
        render: options.render ?? false,
        actor: auditActor(request.auth),
        mailer,
        publicUrl: options.publicUrl,
      });
      return { scan: result.scan, counts: result.counts };
    } catch (err) {
      return reply
        .code(502)
        .send({ error: err instanceof Error ? err.message : 'Scan failed' });
    }
  });

  app.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
    '/api/targets/:id/scans',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'read');
      if (denied) return;
      const limit = Number(request.query.limit ?? 20);
      return repo.listScans(target.id, Number.isFinite(limit) ? limit : 20);
    },
  );

  app.get<{ Params: { id: string }; Querystring: { status?: string } }>(
    '/api/targets/:id/issues',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'read');
      if (denied) return;

      let status: IssueStatus | undefined;
      if (request.query.status !== undefined) {
        const parsed = issueStatusSchema.safeParse(request.query.status);
        if (!parsed.success) return badRequest(reply, 'status must be open, fixed or regressed');
        status = parsed.data;
      }
      return repo.listIssues(target.id, status);
    },
  );

  app.get<{ Params: { id: string } }>('/api/targets/:id/fixes', async (request, reply) => {
    const target = await repo.getTarget(request.params.id);
    if (!target) return reply.code(404).send({ error: 'Target not found' });
    const denied = await checkAccess(request, reply, target.projectId, 'read');
    if (denied) return;
    return repo.listFixes(target.id);
  });

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/targets/:id/report',
    async (request, reply) => {
      const parsed = reportSchema.safeParse(request.body ?? {});
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());

      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'write');
      if (denied) return;
      const project = await repo.getProject(target.projectId);
      const issues = await repo.listIssues(target.id);
      const standard = parsed.data.standard ?? 'WCAG 2.2 AA';

      const html = generateReport({
        projectName: project?.name ?? 'Unknown project',
        targetName: target.name,
        targetUrl: target.url,
        standard,
        generatedAt: new Date().toISOString(),
        issues,
        brandName: project?.brandName ?? null,
        brandColor: project?.brandColor ?? null,
      });
      const report = await repo.createReport({
        projectId: target.projectId,
        targetId: target.id,
        standard,
        html,
        shareToken: randomUUID().replace(/-/g, ''),
      });
      await recordAudit(request, target.projectId, 'report.created', 'report', report.id, {
        standard,
        targetId: target.id,
      });
      return reply.code(201).send(report);
    },
  );

  // Scans
  app.get<{ Params: { id: string } }>('/api/scans/:id', async (request, reply) => {
    const scan = await repo.getScan(request.params.id);
    if (!scan) return reply.code(404).send({ error: 'Scan not found' });
    const target = await repo.getTarget(scan.targetId);
    if (!target) return reply.code(404).send({ error: 'Target not found' });
    const denied = await checkAccess(request, reply, target.projectId, 'read');
    if (denied) return;
    return scan;
  });

  // Issues
  app.get<{ Params: { id: string } }>('/api/issues/:id', async (request, reply) => {
    const issue = await repo.getIssue(request.params.id);
    if (!issue) return reply.code(404).send({ error: 'Issue not found' });
    const target = await repo.getTarget(issue.targetId);
    if (!target) return reply.code(404).send({ error: 'Target not found' });
    const denied = await checkAccess(request, reply, target.projectId, 'read');
    if (denied) return;
    return issue;
  });

  app.post<{ Params: { id: string } }>('/api/issues/:id/fix', async (request, reply) => {
    const issue = await repo.getIssue(request.params.id);
    if (!issue) return reply.code(404).send({ error: 'Issue not found' });
    const target = await repo.getTarget(issue.targetId);
    if (!target) return reply.code(404).send({ error: 'Target not found' });
    const denied = await checkAccess(request, reply, target.projectId, 'write');
    if (denied) return;
    const fix = await repo.createFix({ issueId: issue.id, ruleId: issue.ruleId });
    await recordAudit(request, target.projectId, 'fix.created', 'fix', fix.id, {
      ruleId: fix.ruleId,
      issueId: issue.id,
      targetId: target.id,
    });
    return reply.code(201).send(fix);
  });

  // Fixes
  app.get<{ Querystring: { targetId?: string } }>('/api/fixes', async (request, reply) => {
    if (request.query.targetId) {
      const target = await repo.getTarget(request.query.targetId);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'read');
      if (denied) return;
      return repo.listFixes(target.id);
    }
    const ids = await userTargetIds(request.auth);
    if (!ids) return repo.listFixes();
    const lists = await Promise.all(ids.map((id) => repo.listFixes(id)));
    return lists.flat();
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    '/api/fixes/:id',
    async (request, reply) => {
      const parsed = fixPatchSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const existing = await repo.getFix(request.params.id);
      if (!existing) return reply.code(404).send({ error: 'Fix not found' });
      const issue = await repo.getIssue(existing.issueId);
      const target = issue ? await repo.getTarget(issue.targetId) : null;
      if (!target) return reply.code(404).send({ error: 'Fix target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'write');
      if (denied) return;
      const fix = await repo.updateFix(existing.id, parsed.data);
      if (fix) {
        await recordAudit(request, target.projectId, 'fix.updated', 'fix', fix.id, {
          status: fix.status,
          prUrl: fix.prUrl,
        });
      }
      return fix;
    },
  );

  // Reports
  app.get<{ Querystring: { targetId?: string } }>('/api/reports', async (request, reply) => {
    if (request.query.targetId) {
      const target = await repo.getTarget(request.query.targetId);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'read');
      if (denied) return;
      return repo.listReports(target.id);
    }
    const ids = await userTargetIds(request.auth);
    if (!ids) return repo.listReports();
    const lists = await Promise.all(ids.map((id) => repo.listReports(id)));
    return lists.flat();
  });

  app.get<{ Params: { id: string } }>('/api/reports/:id', async (request, reply) => {
    const report = await repo.getReport(request.params.id);
    if (!report) return reply.code(404).send({ error: 'Report not found' });
    const denied = await checkAccess(request, reply, report.projectId, 'read');
    if (denied) return;
    return report;
  });

  app.get<{ Params: { id: string } }>('/api/reports/:id/view', async (request, reply) => {
    const report = await repo.getReport(request.params.id);
    if (!report) return reply.code(404).send({ error: 'Report not found' });
    const denied = await checkAccess(request, reply, report.projectId, 'read');
    if (denied) return;
    return reply.type('text/html').send(report.html);
  });

  app.get<{ Params: { id: string } }>('/api/reports/:id/pdf', async (request, reply) => {
    const report = await repo.getReport(request.params.id);
    if (!report) return reply.code(404).send({ error: 'Report not found' });
    const denied = await checkAccess(request, reply, report.projectId, 'read');
    if (denied) return;
    try {
      const pdf = await renderReportPdf(report.html);
      return reply
        .type('application/pdf')
        .header(
          'content-disposition',
          `attachment; filename="accesspatch-report-${report.id}.pdf"`,
        )
        .send(pdf);
    } catch (err) {
      return reply
        .code(500)
        .send({ error: err instanceof Error ? err.message : 'PDF generation failed' });
    }
  });

  // Public, shareable report link (no API token required).
  app.get<{ Params: { token: string } }>('/share/reports/:token', async (request, reply) => {
    const report = await repo.getReportByShareToken(request.params.token);
    if (!report) return reply.code(404).send({ error: 'Report not found' });
    return reply.type('text/html').send(report.html);
  });

  app.get<{ Params: { token: string } }>('/share/reports/:token/pdf', async (request, reply) => {
    const report = await repo.getReportByShareToken(request.params.token);
    if (!report) return reply.code(404).send({ error: 'Report not found' });
    try {
      const pdf = await renderReportPdf(report.html);
      return reply
        .type('application/pdf')
        .header(
          'content-disposition',
          `attachment; filename="accesspatch-report-${report.id}.pdf"`,
        )
        .send(pdf);
    } catch (err) {
      return reply
        .code(500)
        .send({ error: err instanceof Error ? err.message : 'PDF generation failed' });
    }
  });

  // GitHub
  app.post<{ Params: { id: string } }>(
    '/api/targets/:id/pull-request',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'write');
      if (denied) return;
      if (!target.repoOwner || !target.repoName) {
        return reply.code(400).send({ error: 'Target has no GitHub repository configured' });
      }

      const client =
        options.githubClient ??
        (options.githubToken ? createOctokitClient(options.githubToken) : null);
      if (!client) {
        return reply
          .code(400)
          .send({ error: 'GitHub is not configured (set GITHUB_TOKEN or pass a client)' });
      }

      try {
        const branchName = `accesspatch/fixes-${Date.now().toString(36)}`;
        const result = await openFixPullRequest(client, {
          owner: target.repoOwner,
          repo: target.repoName,
          baseBranch: target.branch ?? 'main',
          branchName,
        });
        if (!result) {
          return { pullRequest: null, message: 'No fixable HTML files found.' };
        }

        const issues = await repo.listIssues(target.id, 'open');
        const existing = await repo.listFixes(target.id);
        const alreadyRecorded = new Set(existing.map((fix) => fix.issueId));
        let fixesRecorded = 0;
        for (const issue of issues) {
          if (!issue.fixable || alreadyRecorded.has(issue.id)) continue;
          await repo.createFix({
            issueId: issue.id,
            ruleId: issue.ruleId,
            status: 'pr_opened',
            prUrl: result.url,
          });
          fixesRecorded += 1;
        }
        await recordAudit(request, target.projectId, 'pull_request.opened', 'target', target.id, {
          url: result.url,
          branch: result.branch,
          fixesRecorded,
        });

        return {
          pullRequest: { url: result.url, number: result.number, branch: result.branch },
          changes: result.changes.map((change) => ({
            path: change.path,
            applied: change.applied,
          })),
          fixesRecorded,
        };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'GitHub request failed' });
      }
    },
  );

  app.post('/api/github/webhook', async (request, reply) => {
    const secret = options.githubWebhookSecret;
    if (!secret) return reply.code(400).send({ error: 'Webhook secret is not configured' });

    const raw = (request as unknown as { rawBody?: string }).rawBody;
    const header = request.headers['x-hub-signature-256'];
    const signature = typeof header === 'string' ? header : undefined;
    if (!raw || !verifyWebhookSignature(raw, signature, secret)) {
      return reply.code(401).send({ error: 'Invalid signature' });
    }

    const event = request.headers['x-github-event'];
    if (event === 'ping') return { ok: true };

    if (event === 'push') {
      const payload = (request.body ?? {}) as {
        ref?: string;
        repository?: { name?: string; owner?: { login?: string } };
      };
      const owner = payload.repository?.owner?.login;
      const name = payload.repository?.name;
      const branch = payload.ref?.replace('refs/heads/', '');
      if (!owner || !name) return { ok: true, matched: 0 };

      const targets = (await repo.listTargets()).filter(
        (item) =>
          item.repoOwner === owner &&
          item.repoName === name &&
          (!item.branch || item.branch === branch),
      );
      for (const item of targets) {
        void runScan({
          repo,
          target: item,
          render: options.render ?? false,
          mailer,
          publicUrl: options.publicUrl,
        }).catch(() => {});
      }
      return { ok: true, matched: targets.length };
    }

    return { ok: true };
  });

  // WordPress
  app.post<{ Params: { id: string } }>(
    '/api/targets/:id/wordpress/apply',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'write');
      if (denied) return;

      const client = options.wordpressClient;
      if (!client) {
        return reply.code(400).send({
          error:
            'WordPress is not configured (set WORDPRESS_BASE_URL, WORDPRESS_USERNAME, WORDPRESS_APPLICATION_PASSWORD)',
        });
      }

      try {
        const result = await applyFixesToWordPress(client);
        if (result.changes.length === 0) {
          return { applied: 0, pages: [], message: 'No fixable WordPress pages found.' };
        }

        const fixesRecorded = await recordAppliedFixes(repo, target.id);
        await recordAudit(request, target.projectId, 'wordpress.applied', 'target', target.id, {
          applied: result.changes.length,
          fixesRecorded,
        });
        return { applied: result.changes.length, pages: result.changes, fixesRecorded };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'WordPress request failed' });
      }
    },
  );

  // Shopify
  app.post<{ Params: { id: string } }>(
    '/api/targets/:id/shopify/apply',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'write');
      if (denied) return;

      const client = options.shopifyClient;
      if (!client) {
        return reply.code(400).send({
          error:
            'Shopify is not configured (set SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_ACCESS_TOKEN)',
        });
      }

      try {
        const result = await applyFixesToShopify(client);
        if (result.changes.length === 0) {
          return { applied: 0, pages: [], message: 'No fixable Shopify pages found.' };
        }

        const fixesRecorded = await recordAppliedFixes(repo, target.id);
        await recordAudit(request, target.projectId, 'shopify.applied', 'target', target.id, {
          applied: result.changes.length,
          fixesRecorded,
        });
        return { applied: result.changes.length, pages: result.changes, fixesRecorded };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'Shopify request failed' });
      }
    },
  );

  // Ghost
  app.post<{ Params: { id: string } }>(
    '/api/targets/:id/ghost/apply',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'write');
      if (denied) return;

      const client = options.ghostClient;
      if (!client) {
        return reply.code(400).send({
          error: 'Ghost is not configured (set GHOST_ADMIN_URL and GHOST_ADMIN_API_KEY)',
        });
      }

      try {
        const result = await applyFixesToGhost(client);
        if (result.changes.length === 0) {
          return { applied: 0, pages: [], message: 'No fixable Ghost pages found.' };
        }
        const fixesRecorded = await recordAppliedFixes(repo, target.id);
        await recordAudit(request, target.projectId, 'ghost.applied', 'target', target.id, {
          applied: result.changes.length,
          fixesRecorded,
        });
        return { applied: result.changes.length, pages: result.changes, fixesRecorded };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'Ghost request failed' });
      }
    },
  );

  // Drupal
  app.post<{ Params: { id: string } }>(
    '/api/targets/:id/drupal/apply',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
      const denied = await checkAccess(request, reply, target.projectId, 'write');
      if (denied) return;

      const client = options.drupalClient;
      if (!client) {
        return reply.code(400).send({
          error:
            'Drupal is not configured (set DRUPAL_BASE_URL and DRUPAL_ACCESS_TOKEN or DRUPAL_USERNAME + DRUPAL_PASSWORD)',
        });
      }

      try {
        const result = await applyFixesToDrupal(client);
        if (result.changes.length === 0) {
          return { applied: 0, pages: [], message: 'No fixable Drupal pages found.' };
        }
        const fixesRecorded = await recordAppliedFixes(repo, target.id);
        await recordAudit(request, target.projectId, 'drupal.applied', 'target', target.id, {
          applied: result.changes.length,
          fixesRecorded,
        });
        return { applied: result.changes.length, pages: result.changes, fixesRecorded };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'Drupal request failed' });
      }
    },
  );

  // Billing
  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/checkout',
    async (request, reply) => {
      const parsed = checkoutSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'admin');
      if (denied) return;

      const client = options.billingClient;
      if (!client) {
        return reply.code(400).send({
          error: 'Billing is not configured (configure Creem or Stripe env)',
        });
      }

      const baseUrl = (options.publicUrl ?? 'http://localhost:8080').replace(/\/$/, '');
      try {
        const session = await client.createCheckoutSession({
          projectId: project.id,
          plan: parsed.data.plan,
          successUrl: `${baseUrl}/?checkout=success`,
          cancelUrl: `${baseUrl}/?checkout=cancel`,
        });
        return { url: session.url };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'Billing request failed' });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/billing-portal',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      const denied = await checkAccess(request, reply, project.id, 'admin');
      if (denied) return;
      if (!project.stripeCustomerId) {
        return reply
          .code(400)
          .send({ error: 'Project has no billing customer yet. Subscribe first.' });
      }

      const client = options.billingClient;
      if (!client) {
        return reply.code(400).send({
          error: 'Billing is not configured (configure Creem or Stripe env)',
        });
      }

      const baseUrl = (options.publicUrl ?? 'http://localhost:8080').replace(/\/$/, '');
      try {
        const session = await client.createBillingPortalSession({
          customerId: project.stripeCustomerId,
          returnUrl: `${baseUrl}/?billing=portal`,
        });
        return { url: session.url };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'Billing request failed' });
      }
    },
  );

  const billingProvider = options.billingClient?.provider ?? 'stripe';
  const billingWebhookPath =
    billingProvider === 'creem' ? '/api/creem/webhook' : '/api/stripe/webhook';
  const billingSignatureHeader =
    billingProvider === 'creem' ? 'creem-signature' : 'stripe-signature';

  app.post(billingWebhookPath, async (request, reply) => {
    const client = options.billingClient;
    if (!client) return reply.code(400).send({ error: 'Billing is not configured' });

    const raw = (request as unknown as { rawBody?: string }).rawBody;
    const header = request.headers[billingSignatureHeader];
    const signature = typeof header === 'string' ? header : undefined;
    if (!raw || !signature) {
      return reply.code(400).send({ error: 'Missing payload or signature' });
    }

    let event;
    try {
      event = client.verifyWebhook(raw, signature);
    } catch {
      return reply.code(401).send({ error: 'Invalid signature' });
    }

    const object = event.data.object;
    const projectId = object.metadata?.projectId;
    const plan = object.metadata?.plan;

    try {
      if (event.type === 'checkout.session.completed' && projectId && isPaidPlan(plan)) {
        const before = await repo.getProject(projectId);
        if (!before) return { received: true };
        await repo.updateProject(projectId, {
          plan,
          ...(object.customer !== undefined
            ? { stripeCustomerId: object.customer }
            : {}),
          ...(object.subscription !== undefined
            ? { stripeSubscriptionId: object.subscription }
            : {}),
        });
        if (before.plan !== plan) {
          await recordSystemAudit(projectId, 'plan.changed', 'project', projectId, {
            from: before.plan,
            to: plan,
            source: billingProvider,
            event: event.type,
          });
        }
      } else if (
        event.type === 'customer.subscription.deleted' ||
        event.type === 'customer.subscription.updated'
      ) {
        const active = object.status === 'active' || object.status === 'trialing';
        let targetProject = projectId ? await repo.getProject(projectId) : null;
        if (!targetProject && object.id) {
          targetProject = await repo.getProjectByStripeSubscriptionId(object.id);
        }
        if (targetProject) {
          const nextPlan =
            event.type === 'customer.subscription.deleted' || !active
              ? 'free'
              : isPaidPlan(plan)
                ? plan
                : targetProject.plan;
          await repo.updateProject(targetProject.id, {
            plan: nextPlan,
            ...(object.customer !== undefined
              ? { stripeCustomerId: object.customer }
              : {}),
            ...(object.subscription !== undefined
              ? { stripeSubscriptionId: object.subscription }
              : {}),
          });
          if (targetProject.plan !== nextPlan) {
            await recordSystemAudit(targetProject.id, 'plan.changed', 'project', targetProject.id, {
              from: targetProject.plan,
              to: nextPlan,
              source: billingProvider,
              event: event.type,
            });
          }
        }
      }
      return { received: true };
    } catch (err) {
      return reply
        .code(500)
        .send({ error: err instanceof Error ? err.message : 'Webhook handling failed' });
    }
  });

  // Dashboard (built static site), when present.
  if (options.webDir && existsSync(options.webDir)) {
    await app.register(fastifyStatic, { root: options.webDir });
    app.setNotFoundHandler((request, reply) => {
      if (
        request.method === 'GET' &&
        !request.url.startsWith('/api/') &&
        !request.url.startsWith('/share/')
      ) {
        return reply.type('text/html').sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  return app;
}
