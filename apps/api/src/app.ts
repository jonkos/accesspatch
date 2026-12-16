import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import type { Repository } from '@accesspatch/store';
import type { IssueStatus } from '@accesspatch/store';
import { generateReport } from '@accesspatch/report';
import { runScan } from './runner.js';

export interface AppOptions {
  repo: Repository;
  token?: string;
  render?: boolean;
  webDir?: string | null;
  logger?: boolean;
}

const projectSchema = z.object({ name: z.string().min(1) });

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
  status: z.enum(['proposed', 'pr_opened', 'merged', 'rejected']).optional(),
  prUrl: z.string().url().nullable().optional(),
});

const issueStatusSchema = z.enum(['open', 'fixed', 'regressed']);

function badRequest(reply: FastifyReply, details: unknown) {
  return reply.code(400).send({ error: 'Invalid request', details });
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  const { repo } = options;

  await app.register(cors, { origin: true });

  const token = options.token;
  app.addHook('preHandler', async (request, reply) => {
    if (!token) return;
    if (!request.url.startsWith('/api/')) return;
    if (request.url.startsWith('/api/health')) return;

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

      const target = await repo.createTarget({
        projectId: project.id,
        name: parsed.data.name,
        url: parsed.data.url,
        repoOwner: parsed.data.repoOwner,
        repoName: parsed.data.repoName,
        branch: parsed.data.branch,
        schedule: parsed.data.schedule,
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
      const target = await repo.updateTarget(request.params.id, parsed.data);
      if (!target) return reply.code(404).send({ error: 'Target not found' });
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
      });
      const report = await repo.createReport({
        projectId: target.projectId,
        targetId: target.id,
        standard,
        html,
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
