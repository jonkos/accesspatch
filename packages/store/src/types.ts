import type { Issue, Severity } from '@accesspatch/core';

export type Plan = 'free' | 'pro' | 'agency';
export type ProjectRole = 'owner' | 'editor' | 'viewer';
export type TargetSchedule = 'manual' | 'daily' | 'weekly';
export type ScanStatus = 'queued' | 'running' | 'done' | 'failed';
export type IssueStatus = 'open' | 'fixed' | 'regressed';
export type FixStatus = 'proposed' | 'pr_opened' | 'merged' | 'rejected' | 'applied';
export type AuditActorType = 'user' | 'admin' | 'system';
export type DigestFrequency = 'off' | 'daily' | 'weekly';

export interface Project {
  id: string;
  name: string;
  brandName: string | null;
  brandColor: string | null;
  plan: Plan;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  digestFrequency: DigestFrequency;
  digestLastSentAt: string | null;
  createdAt: string;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface UserRecord extends User {
  passwordHash: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  projectId: string;
  actorType: AuditActorType;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface NewAuditEvent {
  projectId: string;
  actorType: AuditActorType;
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AuditEventListOptions {
  limit?: number;
  offset?: number;
}

export interface PublicScanRecord {
  id: string;
  shareToken: string;
  url: string;
  hostname: string;
  result: Record<string, unknown>;
  leadEmail: string | null;
  createdAt: string;
}

export interface PageViewRecord {
  id: string;
  site: string;
  path: string;
  referrer: string | null;
  createdAt: string;
}

export interface ProjectMember {
  projectId: string;
  userId: string;
  role: ProjectRole;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface ProjectInvite {
  id: string;
  projectId: string;
  email: string;
  role: ProjectRole;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface NewProjectInvite {
  projectId: string;
  email: string;
  role: ProjectRole;
  tokenHash: string;
  expiresAt: string;
  invitedBy?: string | null;
}

export interface Target {
  id: string;
  projectId: string;
  name: string;
  url: string;
  repoOwner: string | null;
  repoName: string | null;
  branch: string | null;
  schedule: TargetSchedule;
  createdAt: string;
}

export interface NewTarget {
  projectId: string;
  name: string;
  url: string;
  repoOwner?: string | null;
  repoName?: string | null;
  branch?: string | null;
  schedule?: TargetSchedule;
}

export interface Scan {
  id: string;
  targetId: string;
  status: ScanStatus;
  issueCount: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface IssueRecord {
  id: string;
  targetId: string;
  scanId: string;
  fingerprint: string;
  ruleId: string;
  wcag: string;
  severity: Severity;
  message: string;
  target: string;
  html: string | null;
  fixable: boolean;
  status: IssueStatus;
  firstSeenScanId: string;
  lastSeenScanId: string;
  createdAt: string;
  updatedAt: string;
}

export interface FixRecord {
  id: string;
  issueId: string;
  ruleId: string;
  status: FixStatus;
  prUrl: string | null;
  createdAt: string;
}

export interface ReportRecord {
  id: string;
  projectId: string;
  targetId: string;
  standard: string;
  html: string;
  shareToken: string | null;
  createdAt: string;
}

export interface ScanMergeCounts {
  created: number;
  updated: number;
  fixed: number;
  regressed: number;
}

export interface Repository {
  listProjects(): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  createProject(name: string): Promise<Project>;
  updateProject(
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
  ): Promise<Project | null>;
  getProjectByStripeCustomerId(customerId: string): Promise<Project | null>;
  getProjectByStripeSubscriptionId(subscriptionId: string): Promise<Project | null>;
  deleteProject(id: string): Promise<boolean>;

  listTargets(projectId?: string): Promise<Target[]>;
  getTarget(id: string): Promise<Target | null>;
  createTarget(input: NewTarget): Promise<Target>;
  updateTarget(
    id: string,
    patch: Partial<Pick<Target, 'name' | 'url' | 'schedule' | 'repoOwner' | 'repoName' | 'branch'>>,
  ): Promise<Target | null>;
  deleteTarget(id: string): Promise<boolean>;

  createScan(targetId: string): Promise<Scan>;
  getScan(id: string): Promise<Scan | null>;
  listScans(targetId?: string, limit?: number): Promise<Scan[]>;
  countScansForProjectSince(projectId: string, since: string): Promise<number>;
  updateScan(
    id: string,
    patch: Partial<Pick<Scan, 'status' | 'issueCount' | 'error' | 'finishedAt'>>,
  ): Promise<Scan | null>;
  applyScanResult(input: {
    scanId: string;
    targetId: string;
    issues: Issue[];
  }): Promise<ScanMergeCounts>;

  listIssues(targetId: string, status?: IssueStatus): Promise<IssueRecord[]>;
  getIssue(id: string): Promise<IssueRecord | null>;

  createFix(input: {
    issueId: string;
    ruleId: string;
    status?: FixStatus;
    prUrl?: string | null;
  }): Promise<FixRecord>;
  getFix(id: string): Promise<FixRecord | null>;
  updateFix(
    id: string,
    patch: Partial<Pick<FixRecord, 'status' | 'prUrl'>>,
  ): Promise<FixRecord | null>;
  listFixes(targetId?: string): Promise<FixRecord[]>;

  createReport(input: {
    projectId: string;
    targetId: string;
    standard: string;
    html: string;
    shareToken?: string | null;
  }): Promise<ReportRecord>;
  getReport(id: string): Promise<ReportRecord | null>;
  getReportByShareToken(shareToken: string): Promise<ReportRecord | null>;
  listReports(targetId?: string): Promise<ReportRecord[]>;

  // Users and sessions
  listUsers(): Promise<User[]>;
  createUser(input: { email: string; name?: string | null; passwordHash: string }): Promise<User>;
  getUser(id: string): Promise<User | null>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  updateUserPassword(userId: string, passwordHash: string): Promise<boolean>;
  updateUserProfile(userId: string, patch: { name?: string | null }): Promise<User | null>;
  createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<SessionRecord>;
  getSessionByTokenHash(
    tokenHash: string,
    now: string,
  ): Promise<{ session: SessionRecord; user: User } | null>;
  listSessionsForUser(userId: string, now: string): Promise<SessionRecord[]>;
  deleteSession(tokenHash: string): Promise<boolean>;
  deleteSessionById(userId: string, sessionId: string): Promise<boolean>;
  deleteOtherSessions(userId: string, keepTokenHash: string): Promise<number>;
  deleteSessionsForUser(userId: string): Promise<number>;
  createPasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<void>;
  consumePasswordReset(tokenHash: string, now: string): Promise<string | null>;

  // Project members
  addProjectMember(projectId: string, userId: string, role: ProjectRole): Promise<ProjectMember>;
  getProjectMember(projectId: string, userId: string): Promise<ProjectMember | null>;
  updateProjectMember(
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMember | null>;
  removeProjectMember(projectId: string, userId: string): Promise<boolean>;
  listProjectMembers(projectId: string): Promise<ProjectMember[]>;
  listProjectsForUser(userId: string): Promise<Project[]>;

  // Public scan demo and site analytics
  createPublicScan(input: {
    shareToken: string;
    url: string;
    hostname: string;
    result: Record<string, unknown>;
  }): Promise<PublicScanRecord>;
  getPublicScanByShareToken(shareToken: string): Promise<PublicScanRecord | null>;
  setPublicScanLead(shareToken: string, email: string): Promise<boolean>;
  createPageView(input: { site: string; path: string; referrer?: string | null }): Promise<void>;
  listPublicScans(since: string): Promise<PublicScanRecord[]>;
  listPageViews(since: string): Promise<PageViewRecord[]>;

  // Project invitations
  createProjectInvite(input: NewProjectInvite): Promise<ProjectInvite>;
  listProjectInvites(projectId: string): Promise<ProjectInvite[]>;
  getProjectInviteByTokenHash(tokenHash: string, now: string): Promise<ProjectInvite | null>;
  acceptProjectInvite(tokenHash: string, now: string): Promise<ProjectInvite | null>;
  revokeProjectInvite(projectId: string, inviteId: string): Promise<boolean>;

  // Audit log
  createAuditEvent(input: NewAuditEvent): Promise<AuditEvent>;
  listAuditEvents(projectId: string, options?: AuditEventListOptions): Promise<AuditEvent[]>;
}
