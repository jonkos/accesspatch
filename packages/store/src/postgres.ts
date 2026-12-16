import type { Pool } from 'pg';
import type { Issue } from '@accesspatch/core';
import type {
  AuditEvent,
  AuditEventListOptions,
  FixRecord,
  FixStatus,
  IssueRecord,
  IssueStatus,
  NewAuditEvent,
  NewProjectInvite,
  NewTarget,
  PageViewRecord,
  Project,
  ProjectInvite,
  ProjectMember,
  ProjectRole,
  PublicScanRecord,
  ReportRecord,
  Repository,
  Scan,
  ScanMergeCounts,
  SessionRecord,
  Target,
  User,
  UserRecord,
} from './types.js';
import { mergeIssues } from './merge.js';

type Row = Record<string, any>;

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function mapProject(row: Row): Project {
  return {
    id: row.id,
    name: row.name,
    brandName: row.brand_name ?? null,
    brandColor: row.brand_color ?? null,
    plan: row.plan ?? 'free',
    stripeCustomerId: row.stripe_customer_id ?? null,
    stripeSubscriptionId: row.stripe_subscription_id ?? null,
    digestFrequency: row.digest_frequency ?? 'off',
    digestLastSentAt: row.digest_last_sent_at ? iso(row.digest_last_sent_at) : null,
    createdAt: iso(row.created_at),
  };
}

function mapTarget(row: Row): Target {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    url: row.url,
    repoOwner: row.repo_owner ?? null,
    repoName: row.repo_name ?? null,
    branch: row.branch ?? null,
    schedule: row.schedule,
    createdAt: iso(row.created_at),
  };
}

function mapScan(row: Row): Scan {
  return {
    id: row.id,
    targetId: row.target_id,
    status: row.status,
    issueCount: row.issue_count,
    error: row.error ?? null,
    startedAt: iso(row.started_at),
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
  };
}

function mapIssue(row: Row): IssueRecord {
  return {
    id: row.id,
    targetId: row.target_id,
    scanId: row.scan_id,
    fingerprint: row.fingerprint,
    ruleId: row.rule_id,
    wcag: row.wcag,
    severity: row.severity,
    message: row.message,
    target: row.target,
    html: row.html ?? null,
    fixable: row.fixable,
    status: row.status,
    firstSeenScanId: row.first_seen_scan_id,
    lastSeenScanId: row.last_seen_scan_id,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapFix(row: Row): FixRecord {
  return {
    id: row.id,
    issueId: row.issue_id,
    ruleId: row.rule_id,
    status: row.status,
    prUrl: row.pr_url ?? null,
    createdAt: iso(row.created_at),
  };
}

function mapReport(row: Row): ReportRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    targetId: row.target_id,
    standard: row.standard,
    html: row.html,
    shareToken: row.share_token ?? null,
    createdAt: iso(row.created_at),
  };
}

function mapUser(row: Row): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name ?? null,
    createdAt: iso(row.created_at),
  };
}

function mapUserRecord(row: Row): UserRecord {
  return { ...mapUser(row), passwordHash: row.password_hash };
}

function mapSession(row: Row): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
  };
}

function mapAuditEvent(row: Row): AuditEvent {
  let metadata: Record<string, unknown> | null = null;
  if (row.metadata) {
    metadata =
      typeof row.metadata === 'string'
        ? (JSON.parse(row.metadata) as Record<string, unknown>)
        : (row.metadata as Record<string, unknown>);
  }
  return {
    id: row.id,
    projectId: row.project_id,
    actorType: row.actor_type,
    actorId: row.actor_id ?? null,
    actorEmail: row.actor_email ?? null,
    action: row.action,
    entityType: row.entity_type ?? null,
    entityId: row.entity_id ?? null,
    metadata,
    createdAt: iso(row.created_at),
  };
}

function mapPublicScan(row: Row): PublicScanRecord {
  const result =
    typeof row.result === 'string'
      ? (JSON.parse(row.result) as Record<string, unknown>)
      : (row.result as Record<string, unknown>);
  return {
    id: row.id,
    shareToken: row.share_token,
    url: row.url,
    hostname: row.hostname,
    result,
    leadEmail: row.lead_email ?? null,
    createdAt: iso(row.created_at),
  };
}

function mapPageView(row: Row): PageViewRecord {
  return {
    id: row.id,
    site: row.site,
    path: row.path,
    referrer: row.referrer ?? null,
    createdAt: iso(row.created_at),
  };
}

function mapProjectInvite(row: Row): ProjectInvite {
  return {
    id: row.id,
    projectId: row.project_id,
    email: row.email,
    role: row.role,
    expiresAt: iso(row.expires_at),
    acceptedAt: row.accepted_at ? iso(row.accepted_at) : null,
    revokedAt: row.revoked_at ? iso(row.revoked_at) : null,
    createdAt: iso(row.created_at),
  };
}

function mapMember(row: Row): ProjectMember {
  return {
    projectId: row.project_id,
    userId: row.user_id,
    role: row.role,
    email: row.email,
    name: row.name ?? null,
    createdAt: iso(row.created_at),
  };
}

export class PostgresRepository implements Repository {
  constructor(private readonly pool: Pool) {}

  async listProjects(): Promise<Project[]> {
    const res = await this.pool.query('select * from projects order by created_at');
    return res.rows.map(mapProject);
  }

  async getProject(id: string): Promise<Project | null> {
    const res = await this.pool.query('select * from projects where id = $1', [id]);
    return res.rows[0] ? mapProject(res.rows[0]) : null;
  }

  async createProject(name: string): Promise<Project> {
    const res = await this.pool.query('insert into projects (name) values ($1) returning *', [name]);
    return mapProject(res.rows[0]);
  }

  async updateProject(
    id: string,
    patch: Partial<
      Pick<
        Project,
        | 'name'
        | 'brandName'
        | 'brandColor'
        | 'plan'
        | 'stripeCustomerId'
        | 'stripeSubscriptionId'
        | 'digestFrequency'
        | 'digestLastSentAt'
      >
    >,
  ): Promise<Project | null> {
    const existing = await this.getProject(id);
    if (!existing) return null;
    const next: Project = { ...existing, ...patch };
    await this.pool.query(
      `update projects
       set name = $2, brand_name = $3, brand_color = $4, plan = $5,
           stripe_customer_id = $6, stripe_subscription_id = $7,
           digest_frequency = $8, digest_last_sent_at = $9
       where id = $1`,
      [
        id,
        next.name,
        next.brandName,
        next.brandColor,
        next.plan,
        next.stripeCustomerId,
        next.stripeSubscriptionId,
        next.digestFrequency,
        next.digestLastSentAt,
      ],
    );
    return next;
  }

  async getProjectByStripeCustomerId(customerId: string): Promise<Project | null> {
    const res = await this.pool.query(
      'select * from projects where stripe_customer_id = $1 limit 1',
      [customerId],
    );
    return res.rows[0] ? mapProject(res.rows[0]) : null;
  }

  async getProjectByStripeSubscriptionId(subscriptionId: string): Promise<Project | null> {
    const res = await this.pool.query(
      'select * from projects where stripe_subscription_id = $1 limit 1',
      [subscriptionId],
    );
    return res.rows[0] ? mapProject(res.rows[0]) : null;
  }

  async deleteProject(id: string): Promise<boolean> {
    const res = await this.pool.query('delete from projects where id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async listTargets(projectId?: string): Promise<Target[]> {
    const res = projectId
      ? await this.pool.query('select * from targets where project_id = $1 order by created_at', [projectId])
      : await this.pool.query('select * from targets order by created_at');
    return res.rows.map(mapTarget);
  }

  async getTarget(id: string): Promise<Target | null> {
    const res = await this.pool.query('select * from targets where id = $1', [id]);
    return res.rows[0] ? mapTarget(res.rows[0]) : null;
  }

  async createTarget(input: NewTarget): Promise<Target> {
    const res = await this.pool.query(
      `insert into targets (project_id, name, url, repo_owner, repo_name, branch, schedule)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [
        input.projectId,
        input.name,
        input.url,
        input.repoOwner ?? null,
        input.repoName ?? null,
        input.branch ?? null,
        input.schedule ?? 'manual',
      ],
    );
    return mapTarget(res.rows[0]);
  }

  async updateTarget(
    id: string,
    patch: Partial<Pick<Target, 'name' | 'url' | 'schedule' | 'repoOwner' | 'repoName' | 'branch'>>,
  ): Promise<Target | null> {
    const existing = await this.getTarget(id);
    if (!existing) return null;
    const next: Target = { ...existing, ...patch };
    await this.pool.query(
      `update targets set name = $2, url = $3, repo_owner = $4, repo_name = $5, branch = $6, schedule = $7
       where id = $1`,
      [id, next.name, next.url, next.repoOwner, next.repoName, next.branch, next.schedule],
    );
    return next;
  }

  async deleteTarget(id: string): Promise<boolean> {
    const res = await this.pool.query('delete from targets where id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async createScan(targetId: string): Promise<Scan> {
    const res = await this.pool.query('insert into scans (target_id) values ($1) returning *', [targetId]);
    return mapScan(res.rows[0]);
  }

  async getScan(id: string): Promise<Scan | null> {
    const res = await this.pool.query('select * from scans where id = $1', [id]);
    return res.rows[0] ? mapScan(res.rows[0]) : null;
  }

  async listScans(targetId?: string, limit = 20): Promise<Scan[]> {
    const res = targetId
      ? await this.pool.query(
          'select * from scans where target_id = $1 order by started_at desc limit $2',
          [targetId, limit],
        )
      : await this.pool.query('select * from scans order by started_at desc limit $1', [limit]);
    return res.rows.map(mapScan);
  }

  async countScansForProjectSince(projectId: string, since: string): Promise<number> {
    const res = await this.pool.query(
      `select count(*)::int as count from scans s
       join targets t on t.id = s.target_id
       where t.project_id = $1 and s.started_at >= $2`,
      [projectId, since],
    );
    return res.rows[0]?.count ?? 0;
  }

  async updateScan(
    id: string,
    patch: Partial<Pick<Scan, 'status' | 'issueCount' | 'error' | 'finishedAt'>>,
  ): Promise<Scan | null> {
    const existing = await this.getScan(id);
    if (!existing) return null;
    const next: Scan = { ...existing, ...patch };
    await this.pool.query(
      `update scans set status = $2, issue_count = $3, error = $4, finished_at = $5 where id = $1`,
      [id, next.status, next.issueCount, next.error, next.finishedAt],
    );
    return next;
  }

  async applyScanResult(input: {
    scanId: string;
    targetId: string;
    issues: Issue[];
  }): Promise<ScanMergeCounts> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const existingRes = await client.query('select * from issues where target_id = $1', [input.targetId]);
      const existing = existingRes.rows.map(mapIssue);
      const merge = mergeIssues(existing, {
        scanId: input.scanId,
        targetId: input.targetId,
        now: new Date().toISOString(),
        issues: input.issues,
      });

      for (const item of merge.toCreate) {
        await client.query(
          `insert into issues
            (target_id, scan_id, fingerprint, rule_id, wcag, severity, message, target, html,
             fixable, status, first_seen_scan_id, last_seen_scan_id, created_at, updated_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [
            item.targetId,
            item.scanId,
            item.fingerprint,
            item.ruleId,
            item.wcag,
            item.severity,
            item.message,
            item.target,
            item.html,
            item.fixable,
            item.status,
            item.firstSeenScanId,
            item.lastSeenScanId,
            item.createdAt,
            item.updatedAt,
          ],
        );
      }

      for (const record of [...merge.toUpdate, ...merge.toFix]) {
        await client.query(
          'update issues set status = $2, last_seen_scan_id = $3, updated_at = $4 where id = $1',
          [record.id, record.status, record.lastSeenScanId, record.updatedAt],
        );
      }

      await client.query('commit');
      return {
        created: merge.toCreate.length,
        updated: merge.toUpdate.length,
        fixed: merge.toFix.length,
        regressed: merge.newRegressions,
      };
    } catch (err) {
      await client.query('rollback');
      throw err;
    } finally {
      client.release();
    }
  }

  async listIssues(targetId: string, status?: IssueStatus): Promise<IssueRecord[]> {
    const res = status
      ? await this.pool.query(
          'select * from issues where target_id = $1 and status = $2 order by created_at',
          [targetId, status],
        )
      : await this.pool.query('select * from issues where target_id = $1 order by created_at', [targetId]);
    return res.rows.map(mapIssue);
  }

  async getIssue(id: string): Promise<IssueRecord | null> {
    const res = await this.pool.query('select * from issues where id = $1', [id]);
    return res.rows[0] ? mapIssue(res.rows[0]) : null;
  }

  async createFix(input: {
    issueId: string;
    ruleId: string;
    status?: FixStatus;
    prUrl?: string | null;
  }): Promise<FixRecord> {
    const res = await this.pool.query(
      `insert into fixes (issue_id, rule_id, status, pr_url) values ($1, $2, $3, $4) returning *`,
      [input.issueId, input.ruleId, input.status ?? 'proposed', input.prUrl ?? null],
    );
    return mapFix(res.rows[0]);
  }

  async getFix(id: string): Promise<FixRecord | null> {
    const res = await this.pool.query('select * from fixes where id = $1', [id]);
    return res.rows[0] ? mapFix(res.rows[0]) : null;
  }

  async updateFix(
    id: string,
    patch: Partial<Pick<FixRecord, 'status' | 'prUrl'>>,
  ): Promise<FixRecord | null> {
    const existingRes = await this.pool.query('select * from fixes where id = $1', [id]);
    if (!existingRes.rows[0]) return null;
    const next: FixRecord = { ...mapFix(existingRes.rows[0]), ...patch };
    await this.pool.query('update fixes set status = $2, pr_url = $3 where id = $1', [
      id,
      next.status,
      next.prUrl,
    ]);
    return next;
  }

  async listFixes(targetId?: string): Promise<FixRecord[]> {
    const res = targetId
      ? await this.pool.query(
          `select f.* from fixes f join issues i on i.id = f.issue_id
           where i.target_id = $1 order by f.created_at`,
          [targetId],
        )
      : await this.pool.query('select * from fixes order by created_at');
    return res.rows.map(mapFix);
  }

  async createReport(input: {
    projectId: string;
    targetId: string;
    standard: string;
    html: string;
    shareToken?: string | null;
  }): Promise<ReportRecord> {
    const res = await this.pool.query(
      `insert into reports (project_id, target_id, standard, html, share_token)
       values ($1, $2, $3, $4, $5) returning *`,
      [input.projectId, input.targetId, input.standard, input.html, input.shareToken ?? null],
    );
    return mapReport(res.rows[0]);
  }

  async getReport(id: string): Promise<ReportRecord | null> {
    const res = await this.pool.query('select * from reports where id = $1', [id]);
    return res.rows[0] ? mapReport(res.rows[0]) : null;
  }

  async getReportByShareToken(shareToken: string): Promise<ReportRecord | null> {
    const res = await this.pool.query('select * from reports where share_token = $1', [shareToken]);
    return res.rows[0] ? mapReport(res.rows[0]) : null;
  }

  async listReports(targetId?: string): Promise<ReportRecord[]> {
    const res = targetId
      ? await this.pool.query('select * from reports where target_id = $1 order by created_at', [targetId])
      : await this.pool.query('select * from reports order by created_at');
    return res.rows.map(mapReport);
  }

  async listUsers(): Promise<User[]> {
    const res = await this.pool.query('select * from users order by created_at desc');
    return res.rows.map(mapUser);
  }

  async createUser(input: {
    email: string;
    name?: string | null;
    passwordHash: string;
  }): Promise<User> {
    const res = await this.pool.query(
      'insert into users (email, name, password_hash) values ($1, $2, $3) returning *',
      [input.email, input.name ?? null, input.passwordHash],
    );
    return mapUser(res.rows[0]);
  }

  async getUser(id: string): Promise<User | null> {
    const res = await this.pool.query('select * from users where id = $1', [id]);
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query('select * from users where email = $1', [email]);
    return res.rows[0] ? mapUserRecord(res.rows[0]) : null;
  }

  async updateUserPassword(userId: string, passwordHash: string): Promise<boolean> {
    const res = await this.pool.query('update users set password_hash = $2 where id = $1', [
      userId,
      passwordHash,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async updateUserProfile(
    userId: string,
    patch: { name?: string | null },
  ): Promise<User | null> {
    if (patch.name !== undefined) {
      await this.pool.query('update users set name = $2 where id = $1', [userId, patch.name]);
    }
    return this.getUser(userId);
  }

  async listSessionsForUser(userId: string, nowIso: string): Promise<SessionRecord[]> {
    const res = await this.pool.query(
      'select * from sessions where user_id = $1 and expires_at > $2 order by created_at desc',
      [userId, nowIso],
    );
    return res.rows.map(mapSession);
  }

  async deleteSessionById(userId: string, sessionId: string): Promise<boolean> {
    const res = await this.pool.query(
      'delete from sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async deleteOtherSessions(userId: string, keepTokenHash: string): Promise<number> {
    const res = await this.pool.query(
      'delete from sessions where user_id = $1 and token_hash <> $2',
      [userId, keepTokenHash],
    );
    return res.rowCount ?? 0;
  }

  async deleteSessionsForUser(userId: string): Promise<number> {
    const res = await this.pool.query('delete from sessions where user_id = $1', [userId]);
    return res.rowCount ?? 0;
  }

  async createPasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<void> {
    await this.pool.query(
      `with deleted as (
         delete from password_reset_tokens where user_id = $1
       )
       insert into password_reset_tokens (user_id, token_hash, expires_at)
       values ($1, $2, $3)`,
      [input.userId, input.tokenHash, input.expiresAt],
    );
  }

  async consumePasswordReset(tokenHash: string, nowIso: string): Promise<string | null> {
    const res = await this.pool.query(
      `update password_reset_tokens
          set used_at = $2
        where token_hash = $1
          and used_at is null
          and expires_at > $2
        returning user_id`,
      [tokenHash, nowIso],
    );
    return res.rows[0]?.user_id ?? null;
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<SessionRecord> {
    const res = await this.pool.query(
      'insert into sessions (user_id, token_hash, expires_at) values ($1, $2, $3) returning *',
      [input.userId, input.tokenHash, input.expiresAt],
    );
    return mapSession(res.rows[0]);
  }

  async getSessionByTokenHash(
    tokenHash: string,
    nowIso: string,
  ): Promise<{ session: SessionRecord; user: User } | null> {
    const res = await this.pool.query(
      'select * from sessions where token_hash = $1 and expires_at > $2',
      [tokenHash, nowIso],
    );
    if (!res.rows[0]) return null;
    const session = mapSession(res.rows[0]);
    const user = await this.getUser(session.userId);
    if (!user) return null;
    return { session, user };
  }

  async deleteSession(tokenHash: string): Promise<boolean> {
    const res = await this.pool.query('delete from sessions where token_hash = $1', [tokenHash]);
    return (res.rowCount ?? 0) > 0;
  }

  async addProjectMember(
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMember> {
    await this.pool.query(
      `insert into project_members (project_id, user_id, role) values ($1, $2, $3)
       on conflict (project_id, user_id) do update set role = excluded.role`,
      [projectId, userId, role],
    );
    return (await this.getProjectMember(projectId, userId)) as ProjectMember;
  }

  async getProjectMember(projectId: string, userId: string): Promise<ProjectMember | null> {
    const res = await this.pool.query(
      `select m.project_id, m.user_id, m.role, m.created_at, u.email, u.name
       from project_members m join users u on u.id = m.user_id
       where m.project_id = $1 and m.user_id = $2`,
      [projectId, userId],
    );
    return res.rows[0] ? mapMember(res.rows[0]) : null;
  }

  async updateProjectMember(
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMember | null> {
    const res = await this.pool.query(
      'update project_members set role = $3 where project_id = $1 and user_id = $2',
      [projectId, userId, role],
    );
    if (!res.rowCount) return null;
    return this.getProjectMember(projectId, userId);
  }

  async removeProjectMember(projectId: string, userId: string): Promise<boolean> {
    const res = await this.pool.query(
      'delete from project_members where project_id = $1 and user_id = $2',
      [projectId, userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listProjectMembers(projectId: string): Promise<ProjectMember[]> {
    const res = await this.pool.query(
      `select m.project_id, m.user_id, m.role, m.created_at, u.email, u.name
       from project_members m join users u on u.id = m.user_id
       where m.project_id = $1 order by m.created_at`,
      [projectId],
    );
    return res.rows.map(mapMember);
  }

  async listProjectsForUser(userId: string): Promise<Project[]> {
    const res = await this.pool.query(
      `select p.* from projects p join project_members m on m.project_id = p.id
       where m.user_id = $1 order by p.created_at`,
      [userId],
    );
    return res.rows.map(mapProject);
  }

  async createPublicScan(input: {
    shareToken: string;
    url: string;
    hostname: string;
    result: Record<string, unknown>;
  }): Promise<PublicScanRecord> {
    const res = await this.pool.query(
      `insert into public_scans (share_token, url, hostname, result)
       values ($1, $2, $3, $4)
       returning *`,
      [input.shareToken, input.url, input.hostname, JSON.stringify(input.result)],
    );
    return mapPublicScan(res.rows[0]);
  }

  async getPublicScanByShareToken(shareToken: string): Promise<PublicScanRecord | null> {
    const res = await this.pool.query('select * from public_scans where share_token = $1', [
      shareToken,
    ]);
    return res.rows[0] ? mapPublicScan(res.rows[0]) : null;
  }

  async setPublicScanLead(shareToken: string, email: string): Promise<boolean> {
    const res = await this.pool.query(
      'update public_scans set lead_email = $2 where share_token = $1',
      [shareToken, email],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createPageView(input: {
    site: string;
    path: string;
    referrer?: string | null;
  }): Promise<void> {
    await this.pool.query(
      'insert into page_views (site, path, referrer) values ($1, $2, $3)',
      [input.site, input.path, input.referrer ?? null],
    );
  }

  async listPublicScans(since: string): Promise<PublicScanRecord[]> {
    const res = await this.pool.query(
      'select * from public_scans where created_at >= $1 order by created_at asc',
      [since],
    );
    return res.rows.map(mapPublicScan);
  }

  async listPageViews(since: string): Promise<PageViewRecord[]> {
    const res = await this.pool.query(
      'select * from page_views where created_at >= $1 order by created_at asc',
      [since],
    );
    return res.rows.map(mapPageView);
  }

  async createProjectInvite(input: NewProjectInvite): Promise<ProjectInvite> {
    const res = await this.pool.query(
      `with revoked as (
         update project_invites
            set revoked_at = now()
          where project_id = $1 and email = $2
            and accepted_at is null and revoked_at is null
       )
       insert into project_invites
         (project_id, email, role, token_hash, expires_at, invited_by)
       values ($1, $2, $3, $4, $5, $6)
       returning *`,
      [
        input.projectId,
        input.email,
        input.role,
        input.tokenHash,
        input.expiresAt,
        input.invitedBy ?? null,
      ],
    );
    return mapProjectInvite(res.rows[0]);
  }

  async listProjectInvites(projectId: string): Promise<ProjectInvite[]> {
    const res = await this.pool.query(
      'select * from project_invites where project_id = $1 order by created_at desc',
      [projectId],
    );
    return res.rows.map(mapProjectInvite);
  }

  async getProjectInviteByTokenHash(
    tokenHash: string,
    nowIso: string,
  ): Promise<ProjectInvite | null> {
    const res = await this.pool.query(
      `select * from project_invites
       where token_hash = $1
         and accepted_at is null
         and revoked_at is null
         and expires_at > $2`,
      [tokenHash, nowIso],
    );
    return res.rows[0] ? mapProjectInvite(res.rows[0]) : null;
  }

  async acceptProjectInvite(tokenHash: string, nowIso: string): Promise<ProjectInvite | null> {
    const res = await this.pool.query(
      `update project_invites
          set accepted_at = $2
        where token_hash = $1
          and accepted_at is null
          and revoked_at is null
          and expires_at > $2
        returning *`,
      [tokenHash, nowIso],
    );
    return res.rows[0] ? mapProjectInvite(res.rows[0]) : null;
  }

  async revokeProjectInvite(projectId: string, inviteId: string): Promise<boolean> {
    const res = await this.pool.query(
      `update project_invites
          set revoked_at = now()
        where id = $1 and project_id = $2
          and accepted_at is null and revoked_at is null`,
      [inviteId, projectId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createAuditEvent(input: NewAuditEvent): Promise<AuditEvent> {
    const res = await this.pool.query(
      `insert into audit_events
         (project_id, actor_type, actor_id, actor_email, action, entity_type, entity_id, metadata)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning *`,
      [
        input.projectId,
        input.actorType,
        input.actorId ?? null,
        input.actorEmail ?? null,
        input.action,
        input.entityType ?? null,
        input.entityId ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ],
    );
    return mapAuditEvent(res.rows[0]);
  }

  async listAuditEvents(
    projectId: string,
    options: AuditEventListOptions = {},
  ): Promise<AuditEvent[]> {
    const res = await this.pool.query(
      `select * from audit_events
       where project_id = $1
       order by created_at desc, id desc
       limit $2 offset $3`,
      [projectId, options.limit ?? 50, options.offset ?? 0],
    );
    return res.rows.map(mapAuditEvent);
  }
}
