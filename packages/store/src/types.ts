import type { Issue, Severity } from '@accesspatch/core';

export type Plan = 'free' | 'pro' | 'agency';
export type TargetSchedule = 'manual' | 'daily' | 'weekly';
export type ScanStatus = 'queued' | 'running' | 'done' | 'failed';
export type IssueStatus = 'open' | 'fixed' | 'regressed';
export type FixStatus = 'proposed' | 'pr_opened' | 'merged' | 'rejected' | 'applied';

export interface Project {
  id: string;
  name: string;
  brandName: string | null;
  brandColor: string | null;
  plan: Plan;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  createdAt: string;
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
}
