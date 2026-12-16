import type {
  AdminAnalytics,
  AdminUser,
  AuditEvent,
  FixRecord,
  IssueRecord,
  Project,
  ProjectInvite,
  ProjectMember,
  PublicScanResult,
  ReportRecord,
  Scan,
  SessionInfo,
  Target,
  Usage,
} from './types';

const TOKEN_KEY = 'accesspatch_token';

let token: string | null = localStorage.getItem(TOKEN_KEY);

export class UnauthorizedError extends Error {}

export function getToken(): string | null {
  return token;
}

export function setToken(value: string | null): void {
  const next = value?.trim() ? value.trim() : null;
  token = next;
  if (next) localStorage.setItem(TOKEN_KEY, next);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };
  if (init.body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  if (res.status === 401) throw new UnauthorizedError('Unauthorized');
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let message = `Request failed (${res.status})`;
    try {
      const body = JSON.parse(text) as { error?: unknown };
      if (typeof body.error === 'string' && body.error) message = body.error;
    } catch {
      if (text) message = `${message} ${text.slice(0, 200)}`;
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}

async function downloadFile(path: string): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { headers });
  if (res.status === 401) throw new UnauthorizedError('Unauthorized');
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.blob();
}

export const api = {
  publicScan: (url: string) =>
    request<PublicScanResult>('/api/public/scan', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  getPublicScan: (shareToken: string) =>
    request<PublicScanResult>(`/api/public/scan/${encodeURIComponent(shareToken)}`),
  submitPublicScanLead: (shareToken: string, email: string) =>
    request<{ ok: boolean }>(`/api/public/scan/${encodeURIComponent(shareToken)}/email`, {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  trackPageView: (path: string, referrer: string | null, site = 'app') =>
    request<void>('/api/public/analytics/pageview', {
      method: 'POST',
      body: JSON.stringify({ path, referrer, site }),
    }),
  register: (email: string, password: string, name?: string) =>
    request<{ user: { id: string; email: string; name: string | null }; token: string }>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify({ email, password, name: name || undefined }) },
    ),
  login: (email: string, password: string) =>
    request<{ user: { id: string; email: string; name: string | null }; token: string }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
    ),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  forgotPassword: (email: string) =>
    request<{ ok: boolean }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (resetToken: string, newPassword: string) =>
    request<{ ok: boolean; revoked: number }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: resetToken, newPassword }),
    }),
  getMe: () =>
    request<{ kind: string; user?: { id: string; email: string; name: string | null } }>(
      '/api/auth/me',
    ),
  updateProfile: (name: string | null) =>
    request<{ user: { id: string; email: string; name: string | null } }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
  listSessions: () => request<SessionInfo[]>('/api/auth/sessions'),
  revokeSession: (id: string) =>
    request<void>(`/api/auth/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () =>
    request<{ revoked: number }>('/api/auth/sessions', { method: 'DELETE' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; revoked: number }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  getAdminAnalytics: (days = 30) =>
    request<AdminAnalytics>(`/api/admin/analytics?days=${days}`),
  listAdminUsers: () => request<AdminUser[]>('/api/admin/users'),
  downloadAdminLeads: () => downloadFile('/api/admin/leads.csv'),
  listProjects: () => request<Project[]>('/api/projects'),
  createProject: (name: string) =>
    request<Project>('/api/projects', { method: 'POST', body: JSON.stringify({ name }) }),
  getProject: (id: string) => request<Project>(`/api/projects/${id}`),
  updateProject: (
    id: string,
    patch: {
      name?: string;
      brandName?: string | null;
      brandColor?: string | null;
      digestFrequency?: 'off' | 'daily' | 'weekly';
    },
  ) => request<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  getUsage: (projectId: string) =>
    request<Usage>(`/api/projects/${projectId}/usage`),
  sendDigest: (projectId: string) =>
    request<{ sent: number; failed: number; summary: unknown }>(
      `/api/projects/${projectId}/digest`,
      { method: 'POST' },
    ),
  listAudit: (projectId: string, limit = 25) =>
    request<AuditEvent[]>(`/api/projects/${projectId}/audit?limit=${limit}`),
  createCheckout: (projectId: string, plan: 'pro' | 'agency') =>
    request<{ url: string }>(`/api/projects/${projectId}/checkout`, {
      method: 'POST',
      body: JSON.stringify({ plan }),
    }),
  billingPortal: (projectId: string) =>
    request<{ url: string }>(`/api/projects/${projectId}/billing-portal`, {
      method: 'POST',
    }),
  deleteProject: (id: string) => request<void>(`/api/projects/${id}`, { method: 'DELETE' }),

  listTargets: (projectId: string) =>
    request<Target[]>(`/api/projects/${projectId}/targets`),
  listMembers: (projectId: string) =>
    request<ProjectMember[]>(`/api/projects/${projectId}/members`),
  addMember: (projectId: string, email: string, role: string) =>
    request<ProjectMember>(`/api/projects/${projectId}/members`, {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    }),
  updateMember: (projectId: string, userId: string, role: string) =>
    request<ProjectMember>(`/api/projects/${projectId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  removeMember: (projectId: string, userId: string) =>
    request<void>(`/api/projects/${projectId}/members/${userId}`, { method: 'DELETE' }),
  listInvites: (projectId: string) =>
    request<ProjectInvite[]>(`/api/projects/${projectId}/invites`),
  createInvite: (projectId: string, email: string, role: string) =>
    request<ProjectInvite>(`/api/projects/${projectId}/invites`, {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    }),
  revokeInvite: (projectId: string, inviteId: string) =>
    request<void>(`/api/projects/${projectId}/invites/${inviteId}`, { method: 'DELETE' }),
  acceptInvite: (token: string) =>
    request<{
      ok: boolean;
      projectId: string;
      projectName: string | null;
      role: string;
    }>('/api/invites/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  createTarget: (
    projectId: string,
    input: {
      name: string;
      url: string;
      schedule?: string;
      repoOwner?: string;
      repoName?: string;
      branch?: string;
    },
  ) =>
    request<Target>(`/api/projects/${projectId}/targets`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getTarget: (id: string) => request<Target>(`/api/targets/${id}`),
  deleteTarget: (id: string) => request<void>(`/api/targets/${id}`, { method: 'DELETE' }),

  scanTarget: (id: string) =>
    request<{
      scan: Scan;
      counts: { created: number; updated: number; fixed: number; regressed: number };
    }>(`/api/targets/${id}/scan`, { method: 'POST' }),
  listScans: (targetId: string) => request<Scan[]>(`/api/targets/${targetId}/scans`),
  listIssues: (targetId: string, status?: string) =>
    request<IssueRecord[]>(
      `/api/targets/${targetId}/issues${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),

  createFix: (issueId: string) =>
    request<FixRecord>(`/api/issues/${issueId}/fix`, { method: 'POST' }),
  listFixes: (targetId: string) => request<FixRecord[]>(`/api/targets/${targetId}/fixes`),
  updateFix: (id: string, patch: { status?: string; prUrl?: string | null }) =>
    request<FixRecord>(`/api/fixes/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),

  openPullRequest: (targetId: string) =>
    request<{
      pullRequest: { url: string; number: number; branch: string } | null;
      changes?: { path: string; applied: string[] }[];
      fixesRecorded?: number;
      message?: string;
    }>(`/api/targets/${targetId}/pull-request`, { method: 'POST' }),

  applyWordPress: (targetId: string) =>
    request<{
      applied: number;
      pages?: { pageId: number; slug: string; applied: string[] }[];
      fixesRecorded?: number;
      message?: string;
    }>(`/api/targets/${targetId}/wordpress/apply`, { method: 'POST' }),

  applyShopify: (targetId: string) =>
    request<{
      applied: number;
      pages?: { pageId: number; handle: string; applied: string[] }[];
      fixesRecorded?: number;
      message?: string;
    }>(`/api/targets/${targetId}/shopify/apply`, { method: 'POST' }),

  applyGhost: (targetId: string) =>
    request<{
      applied: number;
      pages?: { pageId: string; slug: string; applied: string[] }[];
      fixesRecorded?: number;
      message?: string;
    }>(`/api/targets/${targetId}/ghost/apply`, { method: 'POST' }),

  applyDrupal: (targetId: string) =>
    request<{
      applied: number;
      pages?: { pageId: string; slug: string; applied: string[] }[];
      fixesRecorded?: number;
      message?: string;
    }>(`/api/targets/${targetId}/drupal/apply`, { method: 'POST' }),

  generateReport: (targetId: string, standard: string) =>
    request<ReportRecord>(`/api/targets/${targetId}/report`, {
      method: 'POST',
      body: JSON.stringify({ standard }),
    }),
  listReports: (targetId: string) =>
    request<ReportRecord[]>(`/api/reports?targetId=${encodeURIComponent(targetId)}`),
  getReport: (id: string) => request<ReportRecord>(`/api/reports/${id}`),
  downloadReportPdf: (id: string) => downloadFile(`/api/reports/${id}/pdf`),
  downloadEvidencePack: (projectId: string) =>
    downloadFile(`/api/projects/${projectId}/evidence`),
};
