import { randomUUID } from 'node:crypto';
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

function now(): string {
  return new Date().toISOString();
}

function toPublicUser(record: UserRecord): User {
  return { id: record.id, email: record.email, name: record.name, createdAt: record.createdAt };
}

function byCreated<T extends { createdAt: string }>(a: T, b: T): number {
  return a.createdAt.localeCompare(b.createdAt);
}

export class InMemoryRepository implements Repository {
  private projects = new Map<string, Project>();
  private targets = new Map<string, Target>();
  private scans = new Map<string, Scan>();
  private issues = new Map<string, IssueRecord>();
  private fixes = new Map<string, FixRecord>();
  private reports = new Map<string, ReportRecord>();
  private users = new Map<string, UserRecord>();
  private sessions = new Map<string, SessionRecord & { tokenHash: string }>();
  private passwordResets = new Map<
    string,
    { userId: string; expiresAt: string; usedAt: string | null }
  >();
  private auditEvents: AuditEvent[] = [];
  private members = new Map<
    string,
    { projectId: string; userId: string; role: ProjectRole; createdAt: string }
  >();
  private invites = new Map<
    string,
    ProjectInvite & { tokenHash: string; invitedBy: string | null }
  >();
  private publicScans = new Map<string, PublicScanRecord>();
  private pageViews: PageViewRecord[] = [];

  async listProjects(): Promise<Project[]> {
    return [...this.projects.values()].sort(byCreated);
  }

  async getProject(id: string): Promise<Project | null> {
    return this.projects.get(id) ?? null;
  }

  async createProject(name: string): Promise<Project> {
    const project: Project = {
      id: randomUUID(),
      name,
      brandName: null,
      brandColor: null,
      plan: 'free',
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      digestFrequency: 'off',
      digestLastSentAt: null,
      createdAt: now(),
    };
    this.projects.set(project.id, project);
    return project;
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
    const existing = this.projects.get(id);
    if (!existing) return null;
    const next: Project = { ...existing, ...patch };
    this.projects.set(id, next);
    return next;
  }

  async getProjectByStripeCustomerId(customerId: string): Promise<Project | null> {
    for (const project of this.projects.values()) {
      if (project.stripeCustomerId === customerId) return project;
    }
    return null;
  }

  async getProjectByStripeSubscriptionId(subscriptionId: string): Promise<Project | null> {
    for (const project of this.projects.values()) {
      if (project.stripeSubscriptionId === subscriptionId) return project;
    }
    return null;
  }

  async deleteProject(id: string): Promise<boolean> {
    if (!this.projects.has(id)) return false;
    for (const target of [...this.targets.values()]) {
      if (target.projectId === id) this.removeTargetData(target.id);
    }
    for (const member of [...this.members.values()]) {
      if (member.projectId === id) this.members.delete(`${member.projectId}:${member.userId}`);
    }
    this.auditEvents = this.auditEvents.filter((event) => event.projectId !== id);
    for (const [tokenHash, invite] of [...this.invites.entries()]) {
      if (invite.projectId === id) this.invites.delete(tokenHash);
    }
    this.projects.delete(id);
    return true;
  }

  async listTargets(projectId?: string): Promise<Target[]> {
    return [...this.targets.values()]
      .filter((target) => !projectId || target.projectId === projectId)
      .sort(byCreated);
  }

  async getTarget(id: string): Promise<Target | null> {
    return this.targets.get(id) ?? null;
  }

  async createTarget(input: NewTarget): Promise<Target> {
    const target: Target = {
      id: randomUUID(),
      projectId: input.projectId,
      name: input.name,
      url: input.url,
      repoOwner: input.repoOwner ?? null,
      repoName: input.repoName ?? null,
      branch: input.branch ?? null,
      schedule: input.schedule ?? 'manual',
      createdAt: now(),
    };
    this.targets.set(target.id, target);
    return target;
  }

  async updateTarget(
    id: string,
    patch: Partial<Pick<Target, 'name' | 'url' | 'schedule' | 'repoOwner' | 'repoName' | 'branch'>>,
  ): Promise<Target | null> {
    const existing = this.targets.get(id);
    if (!existing) return null;
    const next: Target = { ...existing, ...patch };
    this.targets.set(id, next);
    return next;
  }

  async deleteTarget(id: string): Promise<boolean> {
    if (!this.targets.has(id)) return false;
    this.removeTargetData(id);
    this.targets.delete(id);
    return true;
  }

  private removeTargetData(targetId: string): void {
    for (const scan of [...this.scans.values()]) {
      if (scan.targetId === targetId) this.scans.delete(scan.id);
    }
    const issueIds = new Set<string>();
    for (const issue of [...this.issues.values()]) {
      if (issue.targetId === targetId) {
        this.issues.delete(issue.id);
        issueIds.add(issue.id);
      }
    }
    for (const fix of [...this.fixes.values()]) {
      if (issueIds.has(fix.issueId)) this.fixes.delete(fix.id);
    }
    for (const report of [...this.reports.values()]) {
      if (report.targetId === targetId) this.reports.delete(report.id);
    }
  }

  async createScan(targetId: string): Promise<Scan> {
    const scan: Scan = {
      id: randomUUID(),
      targetId,
      status: 'queued',
      issueCount: 0,
      error: null,
      startedAt: now(),
      finishedAt: null,
    };
    this.scans.set(scan.id, scan);
    return scan;
  }

  async getScan(id: string): Promise<Scan | null> {
    return this.scans.get(id) ?? null;
  }

  async listScans(targetId?: string, limit = 20): Promise<Scan[]> {
    return [...this.scans.values()]
      .filter((scan) => !targetId || scan.targetId === targetId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, limit);
  }

  async countScansForProjectSince(projectId: string, since: string): Promise<number> {
    const sinceTime = new Date(since).getTime();
    const targetIds = new Set(
      [...this.targets.values()]
        .filter((target) => target.projectId === projectId)
        .map((target) => target.id),
    );
    let count = 0;
    for (const scan of this.scans.values()) {
      if (targetIds.has(scan.targetId) && new Date(scan.startedAt).getTime() >= sinceTime) {
        count += 1;
      }
    }
    return count;
  }

  async updateScan(
    id: string,
    patch: Partial<Pick<Scan, 'status' | 'issueCount' | 'error' | 'finishedAt'>>,
  ): Promise<Scan | null> {
    const existing = this.scans.get(id);
    if (!existing) return null;
    const next: Scan = { ...existing, ...patch };
    this.scans.set(id, next);
    return next;
  }

  async applyScanResult(input: {
    scanId: string;
    targetId: string;
    issues: Issue[];
  }): Promise<ScanMergeCounts> {
    const existing = await this.listIssues(input.targetId);
    const merge = mergeIssues(existing, {
      scanId: input.scanId,
      targetId: input.targetId,
      now: now(),
      issues: input.issues,
    });

    for (const item of merge.toCreate) {
      const record: IssueRecord = { id: randomUUID(), ...item };
      this.issues.set(record.id, record);
    }
    for (const record of [...merge.toUpdate, ...merge.toFix]) {
      this.issues.set(record.id, record);
    }

    return {
      created: merge.toCreate.length,
      updated: merge.toUpdate.length,
      fixed: merge.toFix.length,
      regressed: merge.newRegressions,
    };
  }

  async listIssues(targetId: string, status?: IssueStatus): Promise<IssueRecord[]> {
    return [...this.issues.values()]
      .filter((issue) => issue.targetId === targetId && (!status || issue.status === status))
      .sort(byCreated);
  }

  async getIssue(id: string): Promise<IssueRecord | null> {
    return this.issues.get(id) ?? null;
  }

  async createFix(input: {
    issueId: string;
    ruleId: string;
    status?: FixStatus;
    prUrl?: string | null;
  }): Promise<FixRecord> {
    const fix: FixRecord = {
      id: randomUUID(),
      issueId: input.issueId,
      ruleId: input.ruleId,
      status: input.status ?? 'proposed',
      prUrl: input.prUrl ?? null,
      createdAt: now(),
    };
    this.fixes.set(fix.id, fix);
    return fix;
  }

  async getFix(id: string): Promise<FixRecord | null> {
    return this.fixes.get(id) ?? null;
  }

  async updateFix(
    id: string,
    patch: Partial<Pick<FixRecord, 'status' | 'prUrl'>>,
  ): Promise<FixRecord | null> {
    const existing = this.fixes.get(id);
    if (!existing) return null;
    const next: FixRecord = { ...existing, ...patch };
    this.fixes.set(id, next);
    return next;
  }

  async listFixes(targetId?: string): Promise<FixRecord[]> {
    const fixes = [...this.fixes.values()];
    if (!targetId) return fixes.sort(byCreated);
    const issueIds = new Set(
      [...this.issues.values()].filter((issue) => issue.targetId === targetId).map((issue) => issue.id),
    );
    return fixes.filter((fix) => issueIds.has(fix.issueId)).sort(byCreated);
  }

  async createReport(input: {
    projectId: string;
    targetId: string;
    standard: string;
    html: string;
    shareToken?: string | null;
  }): Promise<ReportRecord> {
    const report: ReportRecord = {
      id: randomUUID(),
      projectId: input.projectId,
      targetId: input.targetId,
      standard: input.standard,
      html: input.html,
      shareToken: input.shareToken ?? null,
      createdAt: now(),
    };
    this.reports.set(report.id, report);
    return report;
  }

  async getReport(id: string): Promise<ReportRecord | null> {
    return this.reports.get(id) ?? null;
  }

  async getReportByShareToken(shareToken: string): Promise<ReportRecord | null> {
    for (const report of this.reports.values()) {
      if (report.shareToken === shareToken) return report;
    }
    return null;
  }

  async listReports(targetId?: string): Promise<ReportRecord[]> {
    return [...this.reports.values()]
      .filter((report) => !targetId || report.targetId === targetId)
      .sort(byCreated);
  }

  async listUsers(): Promise<User[]> {
    return [...this.users.values()]
      .map(toPublicUser)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createUser(input: {
    email: string;
    name?: string | null;
    passwordHash: string;
  }): Promise<User> {
    const record: UserRecord = {
      id: randomUUID(),
      email: input.email,
      name: input.name ?? null,
      passwordHash: input.passwordHash,
      createdAt: now(),
    };
    this.users.set(record.id, record);
    return toPublicUser(record);
  }

  async getUser(id: string): Promise<User | null> {
    const record = this.users.get(id);
    return record ? toPublicUser(record) : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    for (const record of this.users.values()) {
      if (record.email === email) return record;
    }
    return null;
  }

  async updateUserPassword(userId: string, passwordHash: string): Promise<boolean> {
    const record = this.users.get(userId);
    if (!record) return false;
    record.passwordHash = passwordHash;
    return true;
  }

  async updateUserProfile(
    userId: string,
    patch: { name?: string | null },
  ): Promise<User | null> {
    const record = this.users.get(userId);
    if (!record) return null;
    if (patch.name !== undefined) record.name = patch.name;
    return toPublicUser(record);
  }

  async listSessionsForUser(userId: string, nowIso: string): Promise<SessionRecord[]> {
    const nowTime = new Date(nowIso).getTime();
    return [...this.sessions.values()]
      .filter(
        (session) =>
          session.userId === userId && new Date(session.expiresAt).getTime() > nowTime,
      )
      .map((session) => ({
        id: session.id,
        userId: session.userId,
        expiresAt: session.expiresAt,
        createdAt: session.createdAt,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async deleteSessionById(userId: string, sessionId: string): Promise<boolean> {
    for (const [tokenHash, session] of this.sessions.entries()) {
      if (session.id === sessionId && session.userId === userId) {
        this.sessions.delete(tokenHash);
        return true;
      }
    }
    return false;
  }

  async deleteOtherSessions(userId: string, keepTokenHash: string): Promise<number> {
    let removed = 0;
    for (const [tokenHash, session] of [...this.sessions.entries()]) {
      if (session.userId === userId && tokenHash !== keepTokenHash) {
        this.sessions.delete(tokenHash);
        removed += 1;
      }
    }
    return removed;
  }

  async deleteSessionsForUser(userId: string): Promise<number> {
    let removed = 0;
    for (const [tokenHash, session] of [...this.sessions.entries()]) {
      if (session.userId === userId) {
        this.sessions.delete(tokenHash);
        removed += 1;
      }
    }
    return removed;
  }

  async createPasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<void> {
    for (const [tokenHash, reset] of [...this.passwordResets.entries()]) {
      if (reset.userId === input.userId) this.passwordResets.delete(tokenHash);
    }
    this.passwordResets.set(input.tokenHash, {
      userId: input.userId,
      expiresAt: input.expiresAt,
      usedAt: null,
    });
  }

  async consumePasswordReset(tokenHash: string, nowIso: string): Promise<string | null> {
    const reset = this.passwordResets.get(tokenHash);
    if (!reset || reset.usedAt) return null;
    if (new Date(reset.expiresAt).getTime() <= new Date(nowIso).getTime()) return null;
    reset.usedAt = nowIso;
    return reset.userId;
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<SessionRecord> {
    const record: SessionRecord & { tokenHash: string } = {
      id: randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      createdAt: now(),
    };
    this.sessions.set(input.tokenHash, record);
    return {
      id: record.id,
      userId: record.userId,
      expiresAt: record.expiresAt,
      createdAt: record.createdAt,
    };
  }

  async getSessionByTokenHash(
    tokenHash: string,
    nowIso: string,
  ): Promise<{ session: SessionRecord; user: User } | null> {
    const session = this.sessions.get(tokenHash);
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= new Date(nowIso).getTime()) return null;
    const user = this.users.get(session.userId);
    if (!user) return null;
    return {
      session: {
        id: session.id,
        userId: session.userId,
        expiresAt: session.expiresAt,
        createdAt: session.createdAt,
      },
      user: toPublicUser(user),
    };
  }

  async deleteSession(tokenHash: string): Promise<boolean> {
    return this.sessions.delete(tokenHash);
  }

  async createAuditEvent(input: NewAuditEvent): Promise<AuditEvent> {
    const event: AuditEvent = {
      id: randomUUID(),
      projectId: input.projectId,
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? null,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? null,
      createdAt: now(),
    };
    this.auditEvents.push(event);
    return event;
  }

  async listAuditEvents(
    projectId: string,
    options: AuditEventListOptions = {},
  ): Promise<AuditEvent[]> {
    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;
    return this.auditEvents
      .filter((event) => event.projectId === projectId)
      .slice()
      .reverse()
      .slice(offset, offset + limit);
  }

  async addProjectMember(
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMember> {
    const key = `${projectId}:${userId}`;
    const existing = this.members.get(key);
    if (existing) existing.role = role;
    else this.members.set(key, { projectId, userId, role, createdAt: now() });
    return (await this.getProjectMember(projectId, userId)) as ProjectMember;
  }

  async getProjectMember(projectId: string, userId: string): Promise<ProjectMember | null> {
    const member = this.members.get(`${projectId}:${userId}`);
    if (!member) return null;
    const user = this.users.get(userId);
    if (!user) return null;
    return {
      projectId: member.projectId,
      userId: member.userId,
      role: member.role,
      email: user.email,
      name: user.name,
      createdAt: member.createdAt,
    };
  }

  async updateProjectMember(
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMember | null> {
    const member = this.members.get(`${projectId}:${userId}`);
    if (!member) return null;
    member.role = role;
    return this.getProjectMember(projectId, userId);
  }

  async removeProjectMember(projectId: string, userId: string): Promise<boolean> {
    return this.members.delete(`${projectId}:${userId}`);
  }

  async listProjectMembers(projectId: string): Promise<ProjectMember[]> {
    const result: ProjectMember[] = [];
    for (const member of this.members.values()) {
      if (member.projectId !== projectId) continue;
      const view = await this.getProjectMember(projectId, member.userId);
      if (view) result.push(view);
    }
    return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listProjectsForUser(userId: string): Promise<Project[]> {
    const projectIds = new Set<string>();
    for (const member of this.members.values()) {
      if (member.userId === userId) projectIds.add(member.projectId);
    }
    return [...this.projects.values()]
      .filter((project) => projectIds.has(project.id))
      .sort(byCreated);
  }

  async createPublicScan(input: {
    shareToken: string;
    url: string;
    hostname: string;
    result: Record<string, unknown>;
  }): Promise<PublicScanRecord> {
    const record: PublicScanRecord = {
      id: randomUUID(),
      shareToken: input.shareToken,
      url: input.url,
      hostname: input.hostname,
      result: input.result,
      leadEmail: null,
      createdAt: now(),
    };
    this.publicScans.set(record.shareToken, record);
    return record;
  }

  async getPublicScanByShareToken(shareToken: string): Promise<PublicScanRecord | null> {
    return this.publicScans.get(shareToken) ?? null;
  }

  async setPublicScanLead(shareToken: string, email: string): Promise<boolean> {
    const record = this.publicScans.get(shareToken);
    if (!record) return false;
    record.leadEmail = email;
    return true;
  }

  async createPageView(input: {
    site: string;
    path: string;
    referrer?: string | null;
  }): Promise<void> {
    this.pageViews.push({
      id: randomUUID(),
      site: input.site,
      path: input.path,
      referrer: input.referrer ?? null,
      createdAt: now(),
    });
  }

  async listPublicScans(since: string): Promise<PublicScanRecord[]> {
    const sinceMs = new Date(since).getTime();
    return [...this.publicScans.values()]
      .filter((record) => new Date(record.createdAt).getTime() >= sinceMs)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listPageViews(since: string): Promise<PageViewRecord[]> {
    const sinceMs = new Date(since).getTime();
    return this.pageViews
      .filter((view) => new Date(view.createdAt).getTime() >= sinceMs)
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createProjectInvite(input: NewProjectInvite): Promise<ProjectInvite> {
    for (const invite of this.invites.values()) {
      if (
        invite.projectId === input.projectId &&
        invite.email === input.email &&
        !invite.acceptedAt &&
        !invite.revokedAt
      ) {
        invite.revokedAt = now();
      }
    }
    const invite: ProjectInvite & { tokenHash: string; invitedBy: string | null } = {
      id: randomUUID(),
      projectId: input.projectId,
      email: input.email,
      role: input.role,
      tokenHash: input.tokenHash,
      invitedBy: input.invitedBy ?? null,
      expiresAt: input.expiresAt,
      acceptedAt: null,
      revokedAt: null,
      createdAt: now(),
    };
    this.invites.set(invite.tokenHash, invite);
    return toProjectInvite(invite);
  }

  async listProjectInvites(projectId: string): Promise<ProjectInvite[]> {
    return [...this.invites.values()]
      .filter((invite) => invite.projectId === projectId)
      .slice()
      .reverse()
      .map(toProjectInvite);
  }

  async getProjectInviteByTokenHash(
    tokenHash: string,
    nowIso: string,
  ): Promise<ProjectInvite | null> {
    const invite = this.invites.get(tokenHash);
    if (!invite || invite.acceptedAt || invite.revokedAt) return null;
    if (new Date(invite.expiresAt).getTime() <= new Date(nowIso).getTime()) return null;
    return toProjectInvite(invite);
  }

  async acceptProjectInvite(tokenHash: string, nowIso: string): Promise<ProjectInvite | null> {
    const invite = this.invites.get(tokenHash);
    if (!invite || invite.acceptedAt || invite.revokedAt) return null;
    if (new Date(invite.expiresAt).getTime() <= new Date(nowIso).getTime()) return null;
    invite.acceptedAt = nowIso;
    return toProjectInvite(invite);
  }

  async revokeProjectInvite(projectId: string, inviteId: string): Promise<boolean> {
    for (const invite of this.invites.values()) {
      if (
        invite.projectId === projectId &&
        invite.id === inviteId &&
        !invite.acceptedAt &&
        !invite.revokedAt
      ) {
        invite.revokedAt = now();
        return true;
      }
    }
    return false;
  }
}

function toProjectInvite(invite: ProjectInvite): ProjectInvite {
  return {
    id: invite.id,
    projectId: invite.projectId,
    email: invite.email,
    role: invite.role,
    expiresAt: invite.expiresAt,
    acceptedAt: invite.acceptedAt,
    revokedAt: invite.revokedAt,
    createdAt: invite.createdAt,
  };
}
