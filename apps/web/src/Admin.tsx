import type { AdminAnalytics, AdminUser, Project } from './types';

interface AdminPanelProps {
  analytics: AdminAnalytics | null;
  users: AdminUser[];
  projects: Project[];
  days: number;
  loading: boolean;
  onDaysChange: (days: number) => void;
  onBack: () => void;
  onOpenProject: (project: Project) => void;
  onDownloadLeads: () => void;
}

const RANGES = [7, 30, 90] as const;

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function formatDay(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function AdminPanel({
  analytics,
  users,
  projects,
  days,
  loading,
  onDaysChange,
  onBack,
  onOpenProject,
  onDownloadLeads,
}: AdminPanelProps) {
  const activeDays = (analytics?.byDay ?? [])
    .filter((item) => item.scans > 0 || item.pageviews > 0)
    .slice()
    .reverse();

  return (
    <>
      <header className="page-head">
        <div className="head-row">
          <div>
            <p className="kicker">Admin</p>
            <h1>Admin overview</h1>
          </div>
          <div className="row">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onDownloadLeads}>
              Download leads CSV
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
              Back to projects
            </button>
          </div>
        </div>
        <p className="lead">
          First-party usage from the public scan, shared results and site pageviews. Only
          admin tokens see this panel.
        </p>
      </header>

      <div className="admin-range" role="group" aria-label="Analytics date range">
        {RANGES.map((range) => (
          <button
            key={range}
            type="button"
            className={`btn btn-sm ${days === range ? 'btn-primary' : 'btn-ghost'}`}
            aria-pressed={days === range}
            onClick={() => onDaysChange(range)}
            disabled={loading}
          >
            {range} days
          </button>
        ))}
      </div>

      {!analytics ? (
        <section className="panel">
          <div className="empty-state compact">
            <p>{loading ? 'Loading analytics…' : 'No analytics available yet.'}</p>
          </div>
        </section>
      ) : (
        <>
          <section className="panel" aria-label="Usage totals">
            <p className="muted small">
              Last {analytics.days} days · since {formatDate(analytics.since)}
            </p>
            <div className="admin-stats">
              <div className="admin-stat">
                <span className="admin-stat-label">Public scans</span>
                <strong>{analytics.totals.scans.toLocaleString()}</strong>
              </div>
              <div className="admin-stat">
                <span className="admin-stat-label">Pageviews</span>
                <strong>{analytics.totals.pageviews.toLocaleString()}</strong>
              </div>
              <div className="admin-stat">
                <span className="admin-stat-label">Leads</span>
                <strong>{analytics.totals.leads.toLocaleString()}</strong>
              </div>
              <div className="admin-stat">
                <span className="admin-stat-label">Lead conversion</span>
                <strong>{(analytics.totals.conversionRate * 100).toFixed(1)}%</strong>
              </div>
            </div>
          </section>

          <div className="admin-grid">
            <section className="panel">
              <h2>Projects</h2>
              <p className="muted small">
                Open a project to manage its members, invites and targets.
              </p>
              {projects.length === 0 ? (
                <div className="empty-state compact">
                  <p>No projects yet.</p>
                </div>
              ) : (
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
                        <td>{item.name}</td>
                        <td>{item.plan}</td>
                        <td>{formatDate(item.createdAt)}</td>
                        <td className="right">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onOpenProject(item)}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel">
              <h2>Users</h2>
              {users.length === 0 ? (
                <div className="empty-state compact">
                  <p>No registered users yet.</p>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Name</th>
                      <th>Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((item) => (
                      <tr key={item.id}>
                        <td>{item.email}</td>
                        <td>{item.name ?? '—'}</td>
                        <td>{formatDate(item.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>

          <div className="admin-grid">
            <section className="panel">
              <h2>Top scanned hosts</h2>
              {analytics.topHosts.length === 0 ? (
                <div className="empty-state compact">
                  <p>No public scans in this range yet.</p>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Host</th>
                      <th className="right">Scans</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.topHosts.map((item) => (
                      <tr key={item.hostname}>
                        <td>{item.hostname}</td>
                        <td className="right">{item.count.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel">
              <h2>Top pages</h2>
              {analytics.topPages.length === 0 ? (
                <div className="empty-state compact">
                  <p>No pageviews in this range yet.</p>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Path</th>
                      <th className="right">Views</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.topPages.map((item) => (
                      <tr key={item.path}>
                        <td className="mono small">{item.path}</td>
                        <td className="right">{item.count.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>

          <section className="panel">
            <h2>Daily activity</h2>
            {activeDays.length === 0 ? (
              <div className="empty-state compact">
                <p>No scans or pageviews in this range yet.</p>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Day</th>
                    <th className="right">Scans</th>
                    <th className="right">Pageviews</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDays.map((item) => (
                    <tr key={item.day}>
                      <td>{formatDay(item.day)}</td>
                      <td className="right">{item.scans.toLocaleString()}</td>
                      <td className="right">{item.pageviews.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="panel">
            <h2>Recent leads</h2>
            {analytics.recentLeads.length === 0 ? (
              <div className="empty-state compact">
                <p>No emails captured from public scans yet.</p>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Scanned URL</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.recentLeads.map((lead) => (
                    <tr key={`${lead.email ?? 'lead'}-${lead.createdAt}-${lead.url}`}>
                      <td>
                        {lead.email ? (
                          <a href={`mailto:${lead.email}`}>{lead.email}</a>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="small">{lead.url}</td>
                      <td>{formatDate(lead.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
