import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, getToken, setToken, UnauthorizedError } from './api';
import AdminPanel from './Admin';
import PublicScanPage from './PublicScan';
import UpgradePanel from './Upgrade';
import type {
  AdminAnalytics,
  AdminUser,
  AuditEvent,
  IssueRecord,
  Project,
  ProjectInvite,
  ProjectMember,
  ReportRecord,
  Scan,
  SessionInfo,
  Target,
  Usage,
  FixRecord,
} from './types';

type IssueFilter = 'all' | 'open' | 'fixed' | 'regressed';
type PaidPlan = 'pro' | 'agency';

const STANDARDS = ['WCAG 2.2 AA', 'EAA / EN 301 549', 'ADA (WCAG 2.2 AA)'];
const TARGET_LIMITS: Record<string, number> = { free: 1, pro: 10, agency: 100 };

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function isPublicScanRoute(): boolean {
  const path = window.location.pathname;
  return path === '/scan' || path.startsWith('/scan/');
}

function planIntentFromLocation(): PaidPlan | null {
  const value = new URLSearchParams(window.location.search).get('plan');
  return value === 'pro' || value === 'agency' ? value : null;
}

function inviteStatus(invite: ProjectInvite): 'pending' | 'accepted' | 'revoked' | 'expired' {
  if (invite.acceptedAt) return 'accepted';
  if (invite.revokedAt) return 'revoked';
  if (new Date(invite.expiresAt).getTime() <= Date.now()) return 'expired';
  return 'pending';
}

function describeAuditEvent(event: AuditEvent): string {
  const m = event.metadata ?? {};
  const text = (key: string) => (typeof m[key] === 'string' ? (m[key] as string) : '');
  const count = (key: string) => (typeof m[key] === 'number' ? (m[key] as number) : 0);
  const fields = Array.isArray(m.fields) ? m.fields.join(', ') : '';
  switch (event.action) {
    case 'project.created':
      return `Created project "${text('name')}"`;
    case 'project.updated':
      return `Updated project${fields ? ` (${fields})` : ''}`;
    case 'target.created':
      return `Added target "${text('name')}" (${text('schedule')})`;
    case 'target.updated':
      return `Updated target${fields ? ` (${fields})` : ''}`;
    case 'target.deleted':
      return `Deleted target "${text('name')}"`;
    case 'scan.completed':
      return `Scanned ${text('targetName')}: ${count('issues')} issue(s)`;
    case 'scan.failed':
      return `Scan failed for ${text('targetName')}`;
    case 'fix.created':
      return `Proposed fix for ${text('ruleId')}`;
    case 'fix.updated':
      return `Fix marked ${text('status')}`;
    case 'report.created':
      return `Generated ${text('standard')} report`;
    case 'member.added':
      return `Added ${text('email')} as ${text('role')}`;
    case 'member.updated':
      return `Changed ${text('email')} to ${text('role')}`;
    case 'member.removed':
      return `Removed ${text('email')}`;
    case 'plan.changed':
      return `Plan ${text('from')} → ${text('to')}`;
    case 'digest.sent':
      return `Digest sent to ${count('recipients')} member(s): ${count('newIssues')} new, ${count('fixedIssues')} fixed, ${count('regressedIssues')} regressed`;
    case 'evidence.exported':
      return `Evidence pack exported (${count('reports')} report(s), ${count('scans')} scan(s))`;
    case 'pull_request.opened':
      return `Opened pull request with ${count('fixesRecorded')} fix(es)`;
    case 'wordpress.applied':
      return `Applied ${count('applied')} WordPress page(s)`;
    case 'shopify.applied':
      return `Applied ${count('applied')} Shopify page(s)`;
    case 'ghost.applied':
      return `Applied ${count('applied')} Ghost page(s)`;
    case 'drupal.applied':
      return `Applied ${count('applied')} Drupal page(s)`;
    default:
      return event.entityType ? `${event.entityType} ${event.entityId ?? ''}`.trim() : '';
  }
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [invites, setInvites] = useState<ProjectInvite[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectMember['role']>('viewer');
  const [usage, setUsage] = useState<Usage | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [showAccount, setShowAccount] = useState(false);
  const [accountEmail, setAccountEmail] = useState('');
  const [accountName, setAccountName] = useState('');
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState<Target | null>(null);
  const [issues, setIssues] = useState<IssueRecord[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);
  const [fixes, setFixes] = useState<FixRecord[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);

  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');
  const [reportStandard, setReportStandard] = useState(STANDARDS[0]);

  const [newProjectName, setNewProjectName] = useState('');
  const [brandNameInput, setBrandNameInput] = useState('');
  const [brandColorInput, setBrandColorInput] = useState('');
  const [digestFrequencyInput, setDigestFrequencyInput] =
    useState<Project['digestFrequency']>('off');
  const [newTargetName, setNewTargetName] = useState('');
  const [newTargetUrl, setNewTargetUrl] = useState('');
  const [newTargetSchedule, setNewTargetSchedule] = useState<Target['schedule']>('manual');
  const [newTargetRepoOwner, setNewTargetRepoOwner] = useState('');
  const [newTargetRepoName, setNewTargetRepoName] = useState('');
  const [newTargetBranch, setNewTargetBranch] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [authKind, setAuthKind] = useState<'user' | 'admin' | 'open' | null>(null);
  const [view, setView] = useState<'projects' | 'admin'>(() =>
    window.location.pathname === '/admin' ? 'admin' : 'projects',
  );
  const [planIntent, setPlanIntent] = useState<PaidPlan | null>(planIntentFromLocation);
  const [adminDays, setAdminDays] = useState(30);
  const [adminAnalytics, setAdminAnalytics] = useState<AdminAnalytics | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [showTokenForm, setShowTokenForm] = useState(false);
  const [tokenInput, setTokenInput] = useState(getToken() ?? '');
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [resetToken, setResetToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('reset'),
  );
  const [inviteToken, setInviteToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('invite'),
  );
  const attemptedInvite = useRef<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('');

  async function guard(fn: () => Promise<void>): Promise<void> {
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        setAuthRequired(true);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setLoading(false);
    }
  }

  async function loadProjects(): Promise<void> {
    await guard(async () => {
      const list = await api.listProjects();
      setProjects(list);
      setAuthRequired(false);
      const me = await api.getMe();
      setAuthKind(me.kind === 'admin' || me.kind === 'open' ? me.kind : 'user');
    });
  }

  useEffect(() => {
    if (isPublicScanRoute()) return;
    void loadProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (view !== 'admin') return;
    if (authKind !== 'admin' && authKind !== 'open') return;
    void guard(async () => {
      const [analytics, users] = await Promise.all([
        api.getAdminAnalytics(adminDays),
        api.listAdminUsers(),
      ]);
      setAdminAnalytics(analytics);
      setAdminUsers(users);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, authKind, adminDays]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('checkout');
    if (checkout === 'success') {
      setNotice('Checkout complete. Your plan updates as soon as the billing provider confirms the payment.');
    } else if (checkout === 'cancel') {
      setNotice('Checkout canceled.');
    }
    if (checkout) window.history.replaceState({}, '', window.location.pathname);
  }, []);

  async function refreshTarget(targetId: string, filter: IssueFilter = issueFilter): Promise<void> {
    const [issueList, scanList, fixList, reportList] = await Promise.all([
      api.listIssues(targetId, filter === 'all' ? undefined : filter),
      api.listScans(targetId),
      api.listFixes(targetId),
      api.listReports(targetId),
    ]);
    setIssues(issueList);
    setScans(scanList);
    setFixes(fixList);
    setReports(reportList);
  }

  useEffect(() => {
    if (!inviteToken || authRequired || !getToken()) return;
    if (attemptedInvite.current === inviteToken) return;
    attemptedInvite.current = inviteToken;
    void guard(async () => {
      const result = await api.acceptInvite(inviteToken);
      setInviteToken(null);
      window.history.replaceState({}, '', window.location.pathname);
      setNotice(`Joined ${result.projectName ?? 'the project'} as ${result.role}.`);
      await loadProjects();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviteToken, authRequired]);

  async function refreshAudit(projectId: string): Promise<void> {
    setAuditEvents(await api.listAudit(projectId, 25));
  }

  function handleOpenProject(next: Project): void {
    void guard(async () => {
      setProject(next);
      setTarget(null);
      setNotice(null);
      setBrandNameInput(next.brandName ?? '');
      setBrandColorInput(next.brandColor ?? '');
      setDigestFrequencyInput(next.digestFrequency ?? 'off');
      const [targetList, memberList, inviteList, usageData, auditList] = await Promise.all([
        api.listTargets(next.id),
        api.listMembers(next.id),
        api.listInvites(next.id),
        api.getUsage(next.id),
        api.listAudit(next.id, 25),
      ]);
      setTargets(targetList);
      setMembers(memberList);
      setInvites(inviteList);
      setUsage(usageData);
      setAuditEvents(auditList);
    });
  }

  function handleAccountToggle(): void {
    const next = !showAccount;
    setShowAccount(next);
    if (!next) return;
    void guard(async () => {
      const me = await api.getMe();
      if (me.kind === 'user' && me.user) {
        setAccountEmail(me.user.email);
        setAccountName(me.user.name ?? '');
        setSessions(await api.listSessions());
      } else {
        setAccountEmail('');
        setAccountName('');
        setSessions([]);
      }
    });
  }

  function handleSaveProfile(event: FormEvent): void {
    event.preventDefault();
    void guard(async () => {
      const result = await api.updateProfile(accountName.trim() || null);
      setAccountName(result.user.name ?? '');
      setNotice('Profile saved.');
    });
  }

  function handleChangePassword(event: FormEvent): void {
    event.preventDefault();
    void guard(async () => {
      const result = await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setNotice(`Password changed. Revoked ${result.revoked} other session(s).`);
    });
  }

  function handleRevokeSession(id: string): void {
    void guard(async () => {
      await api.revokeSession(id);
      setSessions(await api.listSessions());
      setNotice('Session revoked.');
    });
  }

  function handleRevokeOtherSessions(): void {
    void guard(async () => {
      const result = await api.revokeOtherSessions();
      setSessions(await api.listSessions());
      setNotice(`Revoked ${result.revoked} session(s).`);
    });
  }

  function handleDeleteProject(): void {
    if (!project) return;
    if (!window.confirm(`Delete project "${project.name}"? This cannot be undone.`)) return;
    void guard(async () => {
      await api.deleteProject(project.id);
      resetToProjects();
      setNotice('Project deleted.');
    });
  }

  function handleDeleteTarget(targetItem: Target): void {
    if (!window.confirm(`Delete target "${targetItem.name}"? This cannot be undone.`)) return;
    void guard(async () => {
      await api.deleteTarget(targetItem.id);
      if (target?.id === targetItem.id) {
        setTarget(null);
        setIssues([]);
        setScans([]);
        setFixes([]);
        setReports([]);
      }
      if (project) {
        const [targetList, usageData] = await Promise.all([
          api.listTargets(project.id),
          api.getUsage(project.id),
        ]);
        setTargets(targetList);
        setUsage(usageData);
        await refreshAudit(project.id);
      }
      setNotice('Target deleted.');
    });
  }

  function handleInviteMember(event: FormEvent): void {
    event.preventDefault();
    if (!project) return;
    const email = inviteEmail.trim();
    if (!email) return;
    void guard(async () => {
      const invite = await api.createInvite(project.id, email, inviteRole);
      setInvites(await api.listInvites(project.id));
      setInviteEmail('');
      await refreshAudit(project.id);
      setNotice(`Invitation sent to ${invite.email}.`);
    });
  }

  function handleRevokeInvite(inviteId: string): void {
    if (!project) return;
    void guard(async () => {
      await api.revokeInvite(project.id, inviteId);
      setInvites(await api.listInvites(project.id));
      await refreshAudit(project.id);
      setNotice('Invitation revoked.');
    });
  }

  function handleMemberRole(userId: string, role: ProjectMember['role']): void {
    if (!project) return;
    void guard(async () => {
      const member = await api.updateMember(project.id, userId, role);
      setMembers((prev) => prev.map((item) => (item.userId === userId ? member : item)));
      await refreshAudit(project.id);
      setNotice(`Updated ${member.email} to ${member.role}.`);
    });
  }

  function handleRemoveMember(userId: string): void {
    if (!project) return;
    void guard(async () => {
      await api.removeMember(project.id, userId);
      setMembers((prev) => prev.filter((item) => item.userId !== userId));
      await refreshAudit(project.id);
      setNotice('Member removed.');
    });
  }

  function handleOpenTarget(next: Target): void {
    void guard(async () => {
      setTarget(next);
      setIssueFilter('all');
      setNotice(null);
      await refreshTarget(next.id, 'all');
    });
  }

  function handleFilterChange(next: IssueFilter): void {
    if (!target) return;
    setIssueFilter(next);
    void guard(async () => {
      setIssues(await api.listIssues(target.id, next === 'all' ? undefined : next));
    });
  }

  function handleScan(): void {
    if (!target) return;
    void guard(async () => {
      const result = await api.scanTarget(target.id);
      setNotice(
        `Scan finished: ${result.scan.issueCount} issue(s) — ${result.counts.created} new, ${result.counts.fixed} fixed, ${result.counts.regressed} regressed.`,
      );
      await refreshTarget(target.id);
      setUsage(await api.getUsage(target.projectId));
    });
  }

  function handleProposeFix(issue: IssueRecord): void {
    if (!target) return;
    void guard(async () => {
      await api.createFix(issue.id);
      await refreshTarget(target.id);
    });
  }

  function handleGenerateReport(): void {
    if (!target) return;
    void guard(async () => {
      await api.generateReport(target.id, reportStandard);
      setNotice(`Report generated (${reportStandard}).`);
      await refreshTarget(target.id);
    });
  }

  function handlePullRequest(): void {
    if (!target) return;
    void guard(async () => {
      const result = await api.openPullRequest(target.id);
      setNotice(
        result.pullRequest
          ? `Pull request opened: ${result.pullRequest.url}`
          : result.message ?? 'No fixable HTML files found.',
      );
      await refreshTarget(target.id);
    });
  }

  function handleApplyWordPress(): void {
    if (!target) return;
    void guard(async () => {
      const result = await api.applyWordPress(target.id);
      setNotice(
        result.applied > 0
          ? `Applied fixes to ${result.applied} WordPress page(s).`
          : result.message ?? 'No fixable WordPress pages found.',
      );
      await refreshTarget(target.id);
    });
  }

  function handleApplyShopify(): void {
    if (!target) return;
    void guard(async () => {
      const result = await api.applyShopify(target.id);
      setNotice(
        result.applied > 0
          ? `Applied fixes to ${result.applied} Shopify page(s).`
          : result.message ?? 'No fixable Shopify pages found.',
      );
      await refreshTarget(target.id);
    });
  }

  function handleApplyGhost(): void {
    if (!target) return;
    void guard(async () => {
      const result = await api.applyGhost(target.id);
      setNotice(
        result.applied > 0
          ? `Applied fixes to ${result.applied} Ghost page(s).`
          : result.message ?? 'No fixable Ghost pages found.',
      );
      await refreshTarget(target.id);
    });
  }

  function handleApplyDrupal(): void {
    if (!target) return;
    void guard(async () => {
      const result = await api.applyDrupal(target.id);
      setNotice(
        result.applied > 0
          ? `Applied fixes to ${result.applied} Drupal page(s).`
          : result.message ?? 'No fixable Drupal pages found.',
      );
      await refreshTarget(target.id);
    });
  }

  function handleBillingPortal(): void {
    if (!project) return;
    void guard(async () => {
      const { url } = await api.billingPortal(project.id);
      window.location.assign(url);
    });
  }

  function handleViewReport(report: ReportRecord): void {
    if (report.shareToken) {
      window.open(`/share/reports/${report.shareToken}`, '_blank', 'noopener');
      return;
    }
    void guard(async () => {
      const full = await api.getReport(report.id);
      const blob = new Blob([full.html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
  }

  function handleDownloadPdf(report: ReportRecord): void {
    void guard(async () => {
      const blob = await api.downloadReportPdf(report.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `accesspatch-report-${report.id}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
  }

  function handleShareReport(report: ReportRecord): void {
    if (!report.shareToken) return;
    const url = `${window.location.origin}/share/reports/${report.shareToken}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).catch(() => undefined);
    }
    setNotice(`Share link: ${url}`);
  }

  function handleCheckout(plan: 'pro' | 'agency'): void {
    if (!project) return;
    void guard(async () => {
      const { url } = await api.createCheckout(project.id, plan);
      window.location.assign(url);
    });
  }

  function handleSaveDigest(event: FormEvent): void {
    event.preventDefault();
    if (!project) return;
    void guard(async () => {
      const updated = await api.updateProject(project.id, {
        digestFrequency: digestFrequencyInput,
      });
      setProject(updated);
      await refreshAudit(project.id);
      setNotice(`Digest frequency set to ${updated.digestFrequency}.`);
    });
  }

  function handleSendDigest(): void {
    if (!project) return;
    void guard(async () => {
      const result = await api.sendDigest(project.id);
      setProject(await api.getProject(project.id));
      await refreshAudit(project.id);
      setNotice(
        `Digest sent to ${result.sent} member(s)${result.failed ? `, ${result.failed} failed` : ''}.`,
      );
    });
  }

  function handleDownloadEvidence(): void {
    if (!project) return;
    void guard(async () => {
      const blob = await api.downloadEvidencePack(project.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `accesspatch-evidence-${project.id}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setNotice('Evidence pack downloaded.');
    });
  }

  function handleSaveBranding(event: FormEvent): void {
    event.preventDefault();
    if (!project) return;
    void guard(async () => {
      const updated = await api.updateProject(project.id, {
        brandName: brandNameInput.trim() || null,
        brandColor: brandColorInput.trim() || null,
      });
      setProject(updated);
      await refreshAudit(project.id);
      setNotice('Project branding saved.');
    });
  }

  function handleCreateProject(event: FormEvent): void {
    event.preventDefault();
    const name = newProjectName.trim();
    if (!name) return;
    void guard(async () => {
      const created = await api.createProject(name);
      setNewProjectName('');
      setProjects((prev) => [...prev, created]);
    });
  }

  function handleCreateTarget(event: FormEvent): void {
    event.preventDefault();
    if (!project) return;
    const name = newTargetName.trim();
    const url = newTargetUrl.trim();
    if (!name || !url) return;
    void guard(async () => {
      const created = await api.createTarget(project.id, {
        name,
        url,
        schedule: newTargetSchedule,
        repoOwner: newTargetRepoOwner.trim() || undefined,
        repoName: newTargetRepoName.trim() || undefined,
        branch: newTargetBranch.trim() || undefined,
      });
      setNewTargetName('');
      setNewTargetUrl('');
      setNewTargetSchedule('manual');
      setNewTargetRepoOwner('');
      setNewTargetRepoName('');
      setNewTargetBranch('');
      setTargets((prev) => [...prev, created]);
      setUsage(await api.getUsage(project.id));
      await refreshAudit(project.id);
    });
  }

  function handleSaveToken(event: FormEvent): void {
    event.preventDefault();
    setToken(tokenInput || null);
    setShowTokenForm(false);
    setAuthRequired(false);
    void loadProjects();
  }

  function handleClearToken(): void {
    setToken(null);
    setTokenInput('');
    setShowTokenForm(false);
    setAuthRequired(false);
    setAuthKind(null);
    void loadProjects();
  }

  function clearPlanIntent(): void {
    setPlanIntent(null);
    const params = new URLSearchParams(window.location.search);
    if (!params.has('plan')) return;
    params.delete('plan');
    const query = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}`,
    );
  }

  function handleUpgradeProject(next: Project): void {
    if (!planIntent) return;
    void guard(async () => {
      const result = await api.createCheckout(next.id, planIntent);
      window.location.assign(result.url);
    });
  }

  function handleCreateAndUpgrade(name: string): void {
    if (!planIntent) return;
    void guard(async () => {
      const created = await api.createProject(name);
      setProjects((prev) => [...prev, created]);
      const result = await api.createCheckout(created.id, planIntent);
      window.location.assign(result.url);
    });
  }

  function openAdmin(): void {
    setView('admin');
    setShowAccount(false);
    setShowTokenForm(false);
    if (window.location.pathname !== '/admin') {
      window.history.replaceState({}, '', '/admin');
    }
  }

  function openProjectFromAdmin(next: Project): void {
    setView('projects');
    if (window.location.pathname === '/admin') window.history.replaceState({}, '', '/');
    handleOpenProject(next);
  }

  function handleDownloadAdminLeads(): void {
    void guard(async () => {
      const blob = await api.downloadAdminLeads();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'accesspatch-leads.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setNotice('Leads CSV downloaded.');
    });
  }

  function handleEmailAuth(event: FormEvent): void {
    event.preventDefault();
    setError(null);
    setLoading(true);

    const action =
      authMode === 'register'
        ? api.register(authEmail, authPassword, authName)
        : api.login(authEmail, authPassword);

    void action
      .then((result) => {
        setToken(result.token);
        setTokenInput(result.token);
        setAuthRequired(false);
        setAuthEmail('');
        setAuthPassword('');
        setAuthName('');
        return loadProjects();
      })
      .catch((err) => {
        if (err instanceof UnauthorizedError) setError('Invalid email or password.');
        else setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  }

  function handleForgotPassword(event: FormEvent): void {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    void api
      .forgotPassword(authEmail)
      .then(() => {
        setAuthMode('login');
        setAuthPassword('');
        setNotice('If that email is registered, a reset link is on its way.');
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }

  function handleResetPassword(event: FormEvent): void {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!resetToken) return;
    if (resetPassword !== resetPasswordConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    void api
      .resetPassword(resetToken, resetPassword)
      .then(() => {
        setResetToken(null);
        setResetPassword('');
        setResetPasswordConfirm('');
        window.history.replaceState({}, '', window.location.pathname);
        setToken(null);
        setTokenInput('');
        setProject(null);
        setTarget(null);
        setAuthMode('login');
        setAuthRequired(true);
        setNotice('Password updated. Sign in with your new password.');
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }

  function handleSignOut(): void {
    void api
      .logout()
      .catch(() => undefined)
      .finally(() => {
        setToken(null);
        setTokenInput('');
        setProject(null);
        setTarget(null);
        setTargets([]);
        setIssues([]);
        setScans([]);
        setFixes([]);
        setReports([]);
        setAuthRequired(true);
        setAuthKind(null);
        setView('projects');
        setAdminAnalytics(null);
        setAdminUsers([]);
        clearPlanIntent();
        if (window.location.pathname === '/admin') window.history.replaceState({}, '', '/');
        setShowAccount(false);
        setAccountEmail('');
        setAccountName('');
        setSessions([]);
        setAuditEvents([]);
        setInvites([]);
        setMembers([]);
        setAuthMode('login');
        setNotice('Signed out.');
      });
  }

  function resetToProjects(): void {
    setView('projects');
    setAdminAnalytics(null);
    setAdminUsers([]);
    clearPlanIntent();
    if (window.location.pathname === '/admin') window.history.replaceState({}, '', '/');
    setProject(null);
    setTarget(null);
    setMembers([]);
    setInvites([]);
    setUsage(null);
    setAuditEvents([]);
    setTargets([]);
    setIssues([]);
    setScans([]);
    setFixes([]);
    setReports([]);
    setNotice(null);
    void loadProjects();
  }

  if (isPublicScanRoute()) {
    return <PublicScanPage />;
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="container topbar-inner">
          <button
            type="button"
            className="brand"
            onClick={resetToProjects}
            aria-label="AccessPatch dashboard"
          >
            <img className="brand-logo" src="/logo.svg" alt="" width={42} height={42} />
          </button>
          <div className="topbar-actions">
            <span className="crumb">
              {project ? project.name : 'Projects'}
              {target ? ` / ${target.name}` : ''}
            </span>
            {authKind === 'admin' || authKind === 'open' ? (
              <button
                type="button"
                className={`btn btn-sm ${view === 'admin' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={openAdmin}
                aria-pressed={view === 'admin'}
              >
                Admin
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setShowTokenForm((value) => !value);
                setTokenInput(getToken() ?? '');
              }}
            >
              API token
            </button>
            {getToken() ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleAccountToggle}>
                Account
              </button>
            ) : null}
            {getToken() ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleSignOut}>
                Sign out
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="container main">
        {showTokenForm && (
          <form className="panel token-form" onSubmit={handleSaveToken}>
            <h2>API token</h2>
            <label htmlFor="token">Send as Bearer token on every API request</label>
            <input
              id="token"
              type="password"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="ACCESS_PATCH_TOKEN"
              autoComplete="off"
            />
            <div className="row">
              <button type="submit" className="btn btn-primary btn-sm">
                Save token
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleClearToken}>
                Clear
              </button>
            </div>
          </form>
        )}

        {showAccount && (
          <section className="panel">
            <h2>Account</h2>
            {!accountEmail ? (
              <p className="muted">
                {authKind === 'admin' || authKind === 'open' ? (
                  <>
                    Signed in with the admin token. Open <strong>Admin</strong> in the header
                    for public scan and site analytics. The token is managed with{' '}
                    <code>ACCESS_PATCH_TOKEN</code>.
                  </>
                ) : (
                  <>
                    Account settings are available for email user sessions. The admin token
                    is managed with <code>ACCESS_PATCH_TOKEN</code>.
                  </>
                )}
              </p>
            ) : (
              <>
                <p className="muted small">Signed in as {accountEmail}</p>
                <form onSubmit={handleSaveProfile} className="row">
                  <label htmlFor="account-name">Name</label>
                  <input
                    id="account-name"
                    value={accountName}
                    onChange={(event) => setAccountName(event.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm">
                    Save profile
                  </button>
                </form>

                <h3>Change password</h3>
                <form onSubmit={handleChangePassword} className="row">
                  <label htmlFor="current-password">Current password</label>
                  <input
                    id="current-password"
                    type="password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                  />
                  <label htmlFor="new-password">New password</label>
                  <input
                    id="new-password"
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    required
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                    Change password
                  </button>
                </form>

                <h3>Sessions</h3>
                {sessions.length === 0 ? (
                  <p className="muted">No active sessions.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Created</th>
                        <th>Expires</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessions.map((item) => (
                        <tr key={item.id}>
                          <td>
                            {formatDate(item.createdAt)}{' '}
                            {item.current ? <span className="badge">current</span> : null}
                          </td>
                          <td>{formatDate(item.expiresAt)}</td>
                          <td className="right">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => handleRevokeSession(item.id)}
                            >
                              Revoke
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className="row" style={{ marginTop: '10px' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleRevokeOtherSessions}
                  >
                    Sign out other sessions
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="alert alert-info" role="status">
            {notice}
          </div>
        )}

        {resetToken ? (
          <section className="panel">
            <h1>Reset password</h1>
            <p>Choose a new password for your account. This also signs out existing sessions.</p>
            <form onSubmit={handleResetPassword} className="stack">
              <label htmlFor="reset-password">New password</label>
              <input
                id="reset-password"
                type="password"
                value={resetPassword}
                onChange={(event) => setResetPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <label htmlFor="reset-password-confirm">Confirm new password</label>
              <input
                id="reset-password-confirm"
                type="password"
                value={resetPasswordConfirm}
                onChange={(event) => setResetPasswordConfirm(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  Update password
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setResetToken(null);
                    setResetPassword('');
                    setResetPasswordConfirm('');
                    window.history.replaceState({}, '', window.location.pathname);
                    setAuthMode('login');
                    setAuthRequired(true);
                  }}
                >
                  Back to sign in
                </button>
              </div>
            </form>
          </section>
        ) : authRequired ? (
          <section className="panel">
            <h1>
              {authMode === 'register'
                ? 'Create account'
                : authMode === 'forgot'
                  ? 'Reset password'
                  : 'Sign in'}
            </h1>
            <p>
              {inviteToken
                ? 'Sign in or create an account to accept your project invitation.'
                : authMode === 'forgot'
                  ? 'Enter your email and we will send a reset link.'
                  : 'Sign in with your email, or use the self-host API token.'}
            </p>
            <form
              onSubmit={authMode === 'forgot' ? handleForgotPassword : handleEmailAuth}
              className="stack"
            >
              {authMode === 'register' && (
                <>
                  <label htmlFor="auth-name">Name</label>
                  <input
                    id="auth-name"
                    value={authName}
                    onChange={(event) => setAuthName(event.target.value)}
                    autoComplete="name"
                  />
                </>
              )}
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                type="email"
                value={authEmail}
                onChange={(event) => setAuthEmail(event.target.value)}
                autoComplete="email"
                required
              />
              {authMode !== 'forgot' && (
                <>
                  <label htmlFor="auth-password">Password</label>
                  <input
                    id="auth-password"
                    type="password"
                    value={authPassword}
                    onChange={(event) => setAuthPassword(event.target.value)}
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    minLength={authMode === 'register' ? 8 : 1}
                    required
                  />
                </>
              )}
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {authMode === 'register'
                    ? 'Create account'
                    : authMode === 'forgot'
                      ? 'Send reset link'
                      : 'Sign in'}
                </button>
                {authMode === 'forgot' ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setAuthMode('login');
                      setError(null);
                      setNotice(null);
                    }}
                  >
                    Back to sign in
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setAuthMode(authMode === 'register' ? 'login' : 'register')}
                  >
                    {authMode === 'register'
                      ? 'Have an account? Sign in'
                      : 'New here? Create account'}
                  </button>
                )}
              </div>
            </form>
            {authMode === 'login' && (
              <p className="muted small" style={{ marginTop: '14px' }}>
                <button
                  type="button"
                  className="linklike"
                  onClick={() => {
                    setAuthMode('forgot');
                    setError(null);
                    setNotice(null);
                  }}
                >
                  Forgot password?
                </button>
              </p>
            )}
            <p className="muted small" style={{ marginTop: '14px' }}>
              Self-host token instead: use the <strong>API token</strong> button above.
            </p>
          </section>
        ) : planIntent ? (
          <UpgradePanel
            plan={planIntent}
            projects={projects}
            loading={loading}
            onCancel={clearPlanIntent}
            onUpgradeProject={handleUpgradeProject}
            onCreateAndUpgrade={handleCreateAndUpgrade}
          />
        ) : view === 'admin' ? (
          authKind === 'admin' || authKind === 'open' ? (
            <AdminPanel
              analytics={adminAnalytics}
              users={adminUsers}
              projects={projects}
              days={adminDays}
              loading={loading}
              onDaysChange={setAdminDays}
              onBack={resetToProjects}
              onOpenProject={openProjectFromAdmin}
              onDownloadLeads={handleDownloadAdminLeads}
            />
          ) : (
            <section className="panel">
              <h1>Admin access required</h1>
              <p>
                Sign in with the admin token to view usage analytics. Use the API token
                button in the header to enter it.
              </p>
              <button type="button" className="btn btn-primary" onClick={resetToProjects}>
                Back to projects
              </button>
            </section>
          )
        ) : target ? (
          <TargetView
            target={target}
            project={project}
            issues={issues}
            scans={scans}
            fixes={fixes}
            reports={reports}
            issueFilter={issueFilter}
            reportStandard={reportStandard}
            loading={loading}
            onBack={() => {
              setTarget(null);
              setIssueFilter('all');
              if (project) {
                void guard(async () => {
                  await refreshAudit(project.id);
                });
              }
            }}
            onFilterChange={handleFilterChange}
            onStandardChange={setReportStandard}
            onScan={handleScan}
            onProposeFix={handleProposeFix}
            onGenerateReport={handleGenerateReport}
            onViewReport={handleViewReport}
            onShareReport={handleShareReport}
            onDownloadPdf={handleDownloadPdf}
            onPullRequest={handlePullRequest}
            onApplyWordPress={handleApplyWordPress}
            onApplyShopify={handleApplyShopify}
            onApplyGhost={handleApplyGhost}
            onApplyDrupal={handleApplyDrupal}
            onDeleteTarget={() => {
              if (target) handleDeleteTarget(target);
            }}
          />
        ) : project ? (
          <>
            <header className="page-head">
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetToProjects}>
                ← Projects
              </button>
              <p className="kicker">Project</p>
              <div className="title-row">
                <h1>{project.name}</h1>
                <span className="badge">{project.plan}</span>
              </div>
              <p className="lead">Targets, team, reports and evidence for this project.</p>
            </header>
            <div className="row page-actions">
              <button type="button" className="btn btn-ghost" onClick={handleDeleteProject}>
                Delete project
              </button>
            </div>

            <section className="panel">
              <h2>Targets</h2>
              {targets.length === 0 ? (
                <div className="empty-state">
                  <p className="kicker">Next step</p>
                  <h3>No targets yet</h3>
                  <p>Add a target URL below to run your first scan and see issues.</p>
                  <a className="btn btn-primary btn-sm" href="#add-target">
                    Add a target
                  </a>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>URL</th>
                      <th>Schedule</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {targets.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <button
                            type="button"
                            className="linklike"
                            onClick={() => handleOpenTarget(item)}
                          >
                            {item.name}
                          </button>
                        </td>
                        <td className="mono small">{item.url}</td>
                        <td>{item.schedule}</td>
                        <td className="right">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleOpenTarget(item)}
                          >
                            Open
                          </button>{' '}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleDeleteTarget(item)}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel" id="add-target">
              <h2>Add target</h2>
              <form onSubmit={handleCreateTarget} className="form-grid">
                <label htmlFor="target-name">Name</label>
                <input
                  id="target-name"
                  value={newTargetName}
                  onChange={(event) => setNewTargetName(event.target.value)}
                  required
                />
                <label htmlFor="target-url">URL</label>
                <input
                  id="target-url"
                  type="url"
                  value={newTargetUrl}
                  onChange={(event) => setNewTargetUrl(event.target.value)}
                  placeholder="https://example.com"
                  required
                />
                <label htmlFor="target-schedule">Schedule</label>
                <select
                  id="target-schedule"
                  value={newTargetSchedule}
                  onChange={(event) =>
                    setNewTargetSchedule(event.target.value as Target['schedule'])
                  }
                >
                  <option value="manual">Manual</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
                <label htmlFor="target-repo-owner">GitHub owner</label>
                <input
                  id="target-repo-owner"
                  value={newTargetRepoOwner}
                  onChange={(event) => setNewTargetRepoOwner(event.target.value)}
                  placeholder="acme"
                />
                <label htmlFor="target-repo-name">GitHub repo</label>
                <input
                  id="target-repo-name"
                  value={newTargetRepoName}
                  onChange={(event) => setNewTargetRepoName(event.target.value)}
                  placeholder="website"
                />
                <label htmlFor="target-branch">Branch</label>
                <input
                  id="target-branch"
                  value={newTargetBranch}
                  onChange={(event) => setNewTargetBranch(event.target.value)}
                  placeholder="main"
                />
                <div />
                <div>
                  <button type="submit" className="btn btn-primary">
                    Add target
                  </button>
                </div>
              </form>
            </section>

            <section className="panel">
              <h2>Members</h2>
              {members.length === 0 ? (
                <div className="empty-state compact">
                  <p>No members yet. Invite a teammate below to collaborate.</p>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Role</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => (
                      <tr key={member.userId}>
                        <td>
                          {member.email}
                          {member.name ? <div className="muted small">{member.name}</div> : null}
                        </td>
                        <td>
                          <select
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            onChange={(event) =>
                              handleMemberRole(
                                member.userId,
                                event.target.value as ProjectMember['role'],
                              )
                            }
                          >
                            <option value="owner">owner</option>
                            <option value="editor">editor</option>
                            <option value="viewer">viewer</option>
                          </select>
                        </td>
                        <td className="right">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleRemoveMember(member.userId)}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <h3>Invite by email</h3>
              <form onSubmit={handleInviteMember} className="row">
                <label htmlFor="invite-email">Invite email</label>
                <input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="teammate@example.com"
                  required
                />
                <label htmlFor="invite-role">Role</label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(event) =>
                    setInviteRole(event.target.value as ProjectMember['role'])
                  }
                >
                  <option value="viewer">viewer</option>
                  <option value="editor">editor</option>
                  <option value="owner">owner</option>
                </select>
                <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                  Send invite
                </button>
              </form>
              {invites.length > 0 && (
                <>
                  <h3>Invitations</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th>Expires</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {invites.map((invite) => {
                        const status = inviteStatus(invite);
                        return (
                          <tr key={invite.id}>
                            <td>{invite.email}</td>
                            <td>{invite.role}</td>
                            <td>
                              <span className={`badge status-${status}`}>{status}</span>
                            </td>
                            <td>{formatDate(invite.expiresAt)}</td>
                            <td className="right">
                              {status === 'pending' ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => handleRevokeInvite(invite.id)}
                                >
                                  Revoke
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </section>

            <section className="panel">
              <h2>Plan</h2>
              <p>
                Current plan: <strong>{project.plan}</strong>
                {usage
                  ? ` · targets ${usage.targets.used}/${usage.targets.limit} · scans (24h) ${usage.scans24h.used}/${usage.scans24h.limit}`
                  : ` · target limit: ${TARGET_LIMITS[project.plan] ?? 1}`}
              </p>
              <div className="row">
                {project.plan === 'free' && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleCheckout('pro')}
                  >
                    Upgrade to Pro
                  </button>
                )}
                {project.plan !== 'agency' && (
                  <button
                    type="button"
                    className={project.plan === 'free' ? 'btn btn-ghost' : 'btn btn-primary'}
                    onClick={() => handleCheckout('agency')}
                  >
                    Upgrade to Agency
                  </button>
                )}
                {project.plan === 'agency' && (
                  <span className="muted">You are on the top plan.</span>
                )}
                {project.stripeCustomerId && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={handleBillingPortal}
                  >
                    Manage billing
                  </button>
                )}
              </div>
            </section>

            <section className="panel">
              <h2>Email digests</h2>
              <p className="muted small">
                Send project members a summary of new, fixed and regressed issues. Scheduled
                digests run from the worker; a manual digest sends immediately.
              </p>
              <form onSubmit={handleSaveDigest} className="row">
                <label htmlFor="digest-frequency">Frequency</label>
                <select
                  id="digest-frequency"
                  value={digestFrequencyInput}
                  onChange={(event) =>
                    setDigestFrequencyInput(event.target.value as Project['digestFrequency'])
                  }
                >
                  <option value="off">Off</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
                <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                  Save digest settings
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleSendDigest}
                  disabled={loading}
                >
                  Send digest now
                </button>
              </form>
              <p className="muted small">
                Last digest: {project.digestLastSentAt ? formatDate(project.digestLastSentAt) : 'never'}
              </p>
            </section>

            <section className="panel">
              <h2>Evidence pack</h2>
              <p className="muted small">
                Download a ZIP with project metadata, targets, issues, scans, fixes, HTML
                reports, and the audit log as CSV and JSON.
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleDownloadEvidence}
                  disabled={loading}
                >
                  Download evidence pack (ZIP)
                </button>
              </div>
            </section>

            <section className="panel">
              <h2>Recent activity</h2>
              {auditEvents.length === 0 ? (
                <div className="empty-state compact">
                  <p>No activity yet. Project changes, scans and fixes will appear here.</p>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Who</th>
                      <th>Action</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditEvents.map((event) => (
                      <tr key={event.id}>
                        <td>{formatDate(event.createdAt)}</td>
                        <td>
                          {event.actorEmail ??
                            (event.actorType === 'admin' ? 'Admin token' : 'System')}
                        </td>
                        <td className="mono small">{event.action}</td>
                        <td>{describeAuditEvent(event)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel">
              <h2>Branding (white-label)</h2>
              <p className="muted small">Shown on client-facing reports.</p>
              <form onSubmit={handleSaveBranding} className="form-grid">
                <label htmlFor="brand-name">Brand name</label>
                <input
                  id="brand-name"
                  value={brandNameInput}
                  onChange={(event) => setBrandNameInput(event.target.value)}
                  placeholder="Your agency"
                />
                <label htmlFor="brand-color">Brand color</label>
                <input
                  id="brand-color"
                  value={brandColorInput}
                  onChange={(event) => setBrandColorInput(event.target.value)}
                  placeholder="#4f46e5"
                />
                <div />
                <div>
                  <button type="submit" className="btn btn-primary">
                    Save branding
                  </button>
                </div>
              </form>
            </section>
          </>
        ) : (
          <>
            <header className="page-head">
              <p className="kicker">Workspace</p>
              <h1>Projects</h1>
              <p className="lead">
                Accessibility monitoring and source-code fixes across your sites.
              </p>
            </header>

            {projects.length === 0 ? (
              <>
                <section className="panel onboarding">
                  <p className="kicker">Start here</p>
                  <h2>Start with one site</h2>
                  <p className="muted">
                    Create a project per site or client, add a target, then scan and fix. You
                    can invite teammates and export compliance evidence at any point.
                  </p>
                  <ol className="onboarding-steps">
                    <li>
                      <span className="onboarding-num">01</span>
                      <div>
                        <strong>Create a project</strong>
                        <p>One workspace per site or client.</p>
                      </div>
                    </li>
                    <li>
                      <span className="onboarding-num">02</span>
                      <div>
                        <strong>Add a target</strong>
                        <p>URL plus optional GitHub repo or CMS details.</p>
                      </div>
                    </li>
                    <li>
                      <span className="onboarding-num">03</span>
                      <div>
                        <strong>Scan, fix, export</strong>
                        <p>Review issues, open fixes and download an evidence pack.</p>
                      </div>
                    </li>
                  </ol>
                  <div className="onboarding-actions">
                    <a className="btn btn-primary btn-sm" href="#new-project">
                      Create your first project
                    </a>
                  </div>
                </section>

                <section className="panel demo-panel">
                  <p className="kicker">Preview</p>
                  <h2>What your dashboard will show</h2>
                  <p className="muted small">
                    Sample data — once you add a target and run a scan, this table fills with
                    your own issues, severities and fix states.
                  </p>
                  <div className="demo-table">
                    <table>
                      <caption>Sample issue preview</caption>
                      <thead>
                        <tr>
                          <th>Rule</th>
                          <th>WCAG</th>
                          <th>Severity</th>
                          <th>Status</th>
                          <th>Fix</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>
                            image-alt
                            <div className="muted small">Image is missing an alt attribute.</div>
                          </td>
                          <td>1.1.1</td>
                          <td>
                            <span className="badge sev-critical">critical</span>
                          </td>
                          <td>
                            <span className="badge status-open">open</span>
                          </td>
                          <td>
                            <span className="badge">pr_opened</span>
                          </td>
                        </tr>
                        <tr>
                          <td>
                            form-label
                            <div className="muted small">Form control has no label.</div>
                          </td>
                          <td>3.3.2</td>
                          <td>
                            <span className="badge sev-serious">serious</span>
                          </td>
                          <td>
                            <span className="badge status-open">open</span>
                          </td>
                          <td>
                            <span className="badge">proposed</span>
                          </td>
                        </tr>
                        <tr>
                          <td>
                            heading-order
                            <div className="muted small">Heading levels should not skip levels.</div>
                          </td>
                          <td>1.3.1</td>
                          <td>
                            <span className="badge sev-moderate">moderate</span>
                          </td>
                          <td>
                            <span className="badge status-fixed">fixed</span>
                          </td>
                          <td>
                            <span className="badge status-applied">applied</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            ) : (
              <section className="panel">
                <h2>All projects</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Plan</th>
                      <th>Created</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {projects.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <button
                            type="button"
                            className="linklike"
                            onClick={() => handleOpenProject(item)}
                          >
                            {item.name}
                          </button>
                        </td>
                        <td>
                          <span className="badge">{item.plan}</span>
                        </td>
                        <td>{formatDate(item.createdAt)}</td>
                        <td className="right">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleOpenProject(item)}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            <section className="panel" id="new-project">
              <h2>New project</h2>
              <form onSubmit={handleCreateProject} className="row">
                <label htmlFor="project-name">Project name</label>
                <input
                  id="project-name"
                  value={newProjectName}
                  onChange={(event) => setNewProjectName(event.target.value)}
                  required
                />
                <button type="submit" className="btn btn-primary">
                  Create project
                </button>
              </form>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

interface TargetViewProps {
  target: Target;
  project: Project | null;
  issues: IssueRecord[];
  scans: Scan[];
  fixes: FixRecord[];
  reports: ReportRecord[];
  issueFilter: IssueFilter;
  reportStandard: string;
  loading: boolean;
  onBack: () => void;
  onFilterChange: (value: IssueFilter) => void;
  onStandardChange: (value: string) => void;
  onScan: () => void;
  onProposeFix: (issue: IssueRecord) => void;
  onGenerateReport: () => void;
  onViewReport: (report: ReportRecord) => void;
  onShareReport: (report: ReportRecord) => void;
  onDownloadPdf: (report: ReportRecord) => void;
  onPullRequest: () => void;
  onApplyWordPress: () => void;
  onApplyShopify: () => void;
  onApplyGhost: () => void;
  onApplyDrupal: () => void;
  onDeleteTarget: () => void;
}

function TargetView(props: TargetViewProps) {
  const { target, issues, scans, fixes, reports } = props;

  return (
    <>
      <div className="head-row">
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={props.onBack}>
            ← {props.project?.name ?? 'Back'}
          </button>
          <h1>{target.name}</h1>
          <p className="muted mono small">
            {target.url} · schedule: {target.schedule}
            {target.repoOwner && target.repoName
              ? ` · repo: ${target.repoOwner}/${target.repoName}${target.branch ? `@${target.branch}` : ''}`
              : ''}
          </p>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={props.onScan}
            disabled={props.loading}
          >
            {props.loading ? 'Scanning…' : 'Scan now'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={props.onPullRequest}
            disabled={props.loading || !target.repoOwner || !target.repoName}
            title={
              target.repoOwner && target.repoName
                ? 'Open a pull request with source fixes'
                : 'Set a GitHub repository on the target first'
            }
          >
            Open pull request
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={props.onApplyWordPress}
            disabled={props.loading}
          >
            Apply to WordPress
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={props.onApplyShopify}
            disabled={props.loading}
          >
            Apply to Shopify
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={props.onApplyGhost}
            disabled={props.loading}
          >
            Apply to Ghost
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={props.onApplyDrupal}
            disabled={props.loading}
          >
            Apply to Drupal
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={props.onDeleteTarget}
            disabled={props.loading}
          >
            Delete target
          </button>
        </div>
      </div>

      <section className="panel">
        <h2>Issues</h2>
        <div className="row">
          <label htmlFor="issue-filter">Status</label>
          <select
            id="issue-filter"
            value={props.issueFilter}
            onChange={(event) => props.onFilterChange(event.target.value as IssueFilter)}
          >
            <option value="all">All</option>
            <option value="open">Open</option>
            <option value="fixed">Fixed</option>
            <option value="regressed">Regressed</option>
          </select>
        </div>

        {issues.length === 0 ? (
          <div className="empty-state compact">
            <h3>{props.issueFilter === 'all' ? 'No issues yet' : 'No matching issues'}</h3>
            <p>
              {props.issueFilter === 'all'
                ? 'Run a scan to see WCAG issues for this target.'
                : 'Try a different status filter.'}
            </p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Rule</th>
                <th>WCAG</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Target</th>
                <th>Fix</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => {
                const fix = fixes.find((item) => item.issueId === issue.id);
                return (
                  <tr key={issue.id}>
                    <td>
                      {issue.ruleId}
                      <div className="muted small">{issue.message}</div>
                    </td>
                    <td>{issue.wcag}</td>
                    <td>
                      <span className={`badge sev-${issue.severity}`}>{issue.severity}</span>
                    </td>
                    <td>
                      <span className={`badge status-${issue.status}`}>{issue.status}</span>
                    </td>
                    <td className="mono small">{issue.target}</td>
                    <td>
                      {fix ? (
                        <span className="muted">
                          {fix.status}
                          {fix.prUrl ? (
                            <>
                              {' · '}
                              <a href={fix.prUrl} target="_blank" rel="noreferrer">
                                PR
                              </a>
                            </>
                          ) : null}
                        </span>
                      ) : issue.fixable ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => props.onProposeFix(issue)}
                        >
                          Propose fix
                        </button>
                      ) : (
                        <span className="muted">manual</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <h2>Reports</h2>
        <div className="row">
          <label htmlFor="report-standard">Standard</label>
          <select
            id="report-standard"
            value={props.reportStandard}
            onChange={(event) => props.onStandardChange(event.target.value)}
          >
            {STANDARDS.map((standard) => (
              <option key={standard} value={standard}>
                {standard}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={props.onGenerateReport}
            disabled={props.loading}
          >
            Generate report
          </button>
        </div>

        {reports.length === 0 ? (
          <div className="empty-state compact">
            <p>No reports yet. Generate one above to create dated evidence.</p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Standard</th>
                <th>Generated</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id}>
                  <td>{report.standard}</td>
                  <td>{formatDate(report.createdAt)}</td>
                  <td className="right">
                    {report.shareToken && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => props.onShareReport(report)}
                      >
                        Share link
                      </button>
                    )}{' '}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => props.onViewReport(report)}
                    >
                      View
                    </button>{' '}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => props.onDownloadPdf(report)}
                    >
                      PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <h2>Scans</h2>
        {scans.length === 0 ? (
          <div className="empty-state compact">
            <p>No scans yet. Run a scan to start tracking regressions.</p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Issues</th>
                <th>Started</th>
                <th>Finished</th>
              </tr>
            </thead>
            <tbody>
              {scans.map((scan) => (
                <tr key={scan.id}>
                  <td>
                    <span className={`badge status-${scan.status}`}>{scan.status}</span>
                  </td>
                  <td>{scan.issueCount}</td>
                  <td>{formatDate(scan.startedAt)}</td>
                  <td>{scan.error ? <span className="sev-critical">{scan.error}</span> : formatDate(scan.finishedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
