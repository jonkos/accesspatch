export interface Project {
  id: string;
  name: string;
  brandName: string | null;
  brandColor: string | null;
  plan: 'free' | 'pro' | 'agency';
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  digestFrequency: 'off' | 'daily' | 'weekly';
  digestLastSentAt: string | null;
  createdAt: string;
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export interface Usage {
  plan: string;
  targets: { used: number; limit: number };
  scans24h: { used: number; limit: number };
}

export interface AuditEvent {
  id: string;
  projectId: string;
  actorType: 'user' | 'admin' | 'system';
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ProjectInvite {
  id: string;
  projectId: string;
  email: string;
  role: 'owner' | 'editor' | 'viewer';
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ProjectMember {
  projectId: string;
  userId: string;
  role: 'owner' | 'editor' | 'viewer';
  email: string;
  name: string | null;
  createdAt: string;
}

export type TargetSchedule = 'manual' | 'daily' | 'weekly';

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

export interface Scan {
  id: string;
  targetId: string;
  status: string;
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
  severity: string;
  message: string;
  target: string;
  html: string | null;
  fixable: boolean;
  status: string;
  firstSeenScanId: string;
  lastSeenScanId: string;
  createdAt: string;
  updatedAt: string;
}

export interface FixRecord {
  id: string;
  issueId: string;
  ruleId: string;
  status: string;
  prUrl: string | null;
  createdAt: string;
}

export interface PublicScanIssue {
  ruleId: string;
  wcag: string;
  severity: 'critical' | 'serious' | 'moderate' | 'minor';
  message: string;
  target: string;
  fixable: boolean;
}

export interface PublicScanResult {
  url: string;
  scannedAt: string;
  totalIssues: number;
  fixableIssues: number;
  bySeverity: Record<'critical' | 'serious' | 'moderate' | 'minor', number>;
  issues: PublicScanIssue[];
  truncated: boolean;
  fixes: string[];
  shareToken: string;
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

export interface AdminAnalytics {
  days: number;
  since: string;
  totals: {
    scans: number;
    pageviews: number;
    leads: number;
    conversionRate: number;
  };
  byDay: Array<{ day: string; scans: number; pageviews: number }>;
  topHosts: Array<{ hostname: string; count: number }>;
  topPages: Array<{ path: string; count: number }>;
  recentLeads: Array<{ email: string | null; url: string; createdAt: string }>;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}
