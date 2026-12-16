import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import type { Repository } from '@accesspatch/store';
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
  isPaidPlan,
  scanLimit,
  scheduleAllowed,
  targetLimit,
  type BillingClient,
} from '@accesspatch/billing';
import { runScan } from './runner.js';
import { renderReportPdf } from './pdf.js';

export interface AppOptions {
  repo: Repository;
  token?: string;
  render?: boolean;
  webDir?: string | null;
  logger?: boolean;
  githubToken?: string;
  githubClient?: GitHubClient;
  githubWebhookSecret?: string;
  wordpressClient?: WordPressClient;
  shopifyClient?: ShopifyClient;
  billingClient?: BillingClient;
  publicUrl?: string;
}

const projectSchema = z.object({ name: z.string().min(1) });

const projectPatchSchema = z.object({
  name: z.string().min(1).optional(),
  brandName: z.string().min(1).nullable().optional(),
  brandColor: z.string().min(1).nullable().optional(),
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
  const app = Fastify({ logger: options.logger ?? false });
  const { repo } = options;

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
    if (!token) return;
    if (!request.url.startsWith('/api/')) return;
    if (request.url.startsWith('/api/health')) return;
    if (request.url.startsWith('/api/github/webhook')) return;
    if (request.url.startsWith('/api/stripe/webhook')) return;

    const auth = request.headers.authorization;
    const bearer = auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length) : undefined;
    const apiKey =
      typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : undefined;

    if (bearer !== token && apiKey !== token) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
  });

  app.get('/api/health', async () => ({ ok: true }));

  // Projects
  app.get('/api/projects', async () => repo.listProjects());

  app.post<{ Body: unknown }>('/api/projects', async (request, reply) => {
    const parsed = projectSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error.flatten());
    const project = await repo.createProject(parsed.data.name);
    return reply.code(201).send(project);
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const project = await repo.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'Project not found' });
    return project;
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id',
    async (request, reply) => {
      const parsed = projectPatchSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const project = await repo.updateProject(request.params.id, parsed.data);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      return project;
    },
  );

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const removed = await repo.deleteProject(request.params.id);
    if (!removed) return reply.code(404).send({ error: 'Project not found' });
    return reply.code(204).send();
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/targets', async (request) => {
    return repo.listTargets(request.params.id);
  });

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/targets',
    async (request, reply) => {
      const parsed = targetSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });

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
      return reply.code(201).send(target);
    },
  );

  // Targets
  app.get<{ Params: { id: string } }>('/api/targets/:id', async (request, reply) => {
    const target = await repo.getTarget(request.params.id);
    if (!target) return reply.code(404).send({ error: 'Target not found' });
    return target;
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    '/api/targets/:id',
    async (request, reply) => {
      const parsed = targetPatchSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const existing = await repo.getTarget(request.params.id);
      if (!existing) return reply.code(404).send({ error: 'Target not found' });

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
      return target;
    },
  );

  app.delete<{ Params: { id: string } }>('/api/targets/:id', async (request, reply) => {
    const removed = await repo.deleteTarget(request.params.id);
    if (!removed) return reply.code(404).send({ error: 'Target not found' });
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>('/api/targets/:id/scan', async (request, reply) => {
    const target = await repo.getTarget(request.params.id);
    if (!target) return reply.code(404).send({ error: 'Target not found' });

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
    async (request) => {
      const limit = Number(request.query.limit ?? 20);
      return repo.listScans(request.params.id, Number.isFinite(limit) ? limit : 20);
    },
  );

  app.get<{ Params: { id: string }; Querystring: { status?: string } }>(
    '/api/targets/:id/issues',
    async (request, reply) => {
      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });

      let status: IssueStatus | undefined;
      if (request.query.status !== undefined) {
        const parsed = issueStatusSchema.safeParse(request.query.status);
        if (!parsed.success) return badRequest(reply, 'status must be open, fixed or regressed');
        status = parsed.data;
      }
      return repo.listIssues(target.id, status);
    },
  );

  app.get<{ Params: { id: string } }>('/api/targets/:id/fixes', async (request) => {
    return repo.listFixes(request.params.id);
  });

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/targets/:id/report',
    async (request, reply) => {
      const parsed = reportSchema.safeParse(request.body ?? {});
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());

      const target = await repo.getTarget(request.params.id);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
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
      return reply.code(201).send(report);
    },
  );

  // Scans
  app.get<{ Params: { id: string } }>('/api/scans/:id', async (request, reply) => {
    const scan = await repo.getScan(request.params.id);
    if (!scan) return reply.code(404).send({ error: 'Scan not found' });
    return scan;
  });

  // Issues
  app.get<{ Params: { id: string } }>('/api/issues/:id', async (request, reply) => {
    const issue = await repo.getIssue(request.params.id);
    if (!issue) return reply.code(404).send({ error: 'Issue not found' });
    return issue;
  });

  app.post<{ Params: { id: string } }>('/api/issues/:id/fix', async (request, reply) => {
    const issue = await repo.getIssue(request.params.id);
    if (!issue) return reply.code(404).send({ error: 'Issue not found' });
    const fix = await repo.createFix({ issueId: issue.id, ruleId: issue.ruleId });
    return reply.code(201).send(fix);
  });

  // Fixes
  app.get<{ Querystring: { targetId?: string } }>('/api/fixes', async (request) => {
    return repo.listFixes(request.query.targetId);
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    '/api/fixes/:id',
    async (request, reply) => {
      const parsed = fixPatchSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error.flatten());
      const fix = await repo.updateFix(request.params.id, parsed.data);
      if (!fix) return reply.code(404).send({ error: 'Fix not found' });
      return fix;
    },
  );

  // Reports
  app.get<{ Querystring: { targetId?: string } }>('/api/reports', async (request) => {
    return repo.listReports(request.query.targetId);
  });

  app.get<{ Params: { id: string } }>('/api/reports/:id', async (request, reply) => {
    const report = await repo.getReport(request.params.id);
    if (!report) return reply.code(404).send({ error: 'Report not found' });
    return report;
  });

  app.get<{ Params: { id: string } }>('/api/reports/:id/view', async (request, reply) => {
    const report = await repo.getReport(request.params.id);
    if (!report) return reply.code(404).send({ error: 'Report not found' });
    return reply.type('text/html').send(report.html);
  });

  app.get<{ Params: { id: string } }>('/api/reports/:id/pdf', async (request, reply) => {
    const report = await repo.getReport(request.params.id);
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
        void runScan({ repo, target: item, render: options.render ?? false }).catch(() => {});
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
        return { applied: result.changes.length, pages: result.changes, fixesRecorded };
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : 'Shopify request failed' });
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

      const client = options.billingClient;
      if (!client) {
        return reply.code(400).send({
          error: 'Billing is not configured (set STRIPE_SECRET_KEY and price ids)',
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
          .send({ error: err instanceof Error ? err.message : 'Stripe request failed' });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/billing-portal',
    async (request, reply) => {
      const project = await repo.getProject(request.params.id);
      if (!project) return reply.code(404).send({ error: 'Project not found' });
      if (!project.stripeCustomerId) {
        return reply
          .code(400)
          .send({ error: 'Project has no Stripe customer yet. Subscribe first.' });
      }

      const client = options.billingClient;
      if (!client) {
        return reply.code(400).send({
          error: 'Billing is not configured (set STRIPE_SECRET_KEY and price ids)',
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
          .send({ error: err instanceof Error ? err.message : 'Stripe request failed' });
      }
    },
  );

  app.post('/api/stripe/webhook', async (request, reply) => {
    const client = options.billingClient;
    if (!client) return reply.code(400).send({ error: 'Billing is not configured' });

    const raw = (request as unknown as { rawBody?: string }).rawBody;
    const header = request.headers['stripe-signature'];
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
        await repo.updateProject(projectId, {
          plan,
          stripeCustomerId: object.customer ?? null,
          stripeSubscriptionId: object.subscription ?? null,
        });
      } else if (
        event.type === 'customer.subscription.deleted' ||
        event.type === 'customer.subscription.updated'
      ) {
        const active = object.status === 'active' || object.status === 'trialing';
        const nextPlan =
          event.type === 'customer.subscription.deleted' || !active
            ? 'free'
            : isPaidPlan(plan)
              ? plan
              : 'pro';
        if (projectId) {
          await repo.updateProject(projectId, { plan: nextPlan });
        } else if (object.id) {
          const project = await repo.getProjectByStripeSubscriptionId(object.id);
          if (project) await repo.updateProject(project.id, { plan: nextPlan });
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
