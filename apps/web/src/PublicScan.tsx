import { useState, type FormEvent } from 'react';
import { api } from './api';
import type { PublicScanResult } from './types';

const SEVERITIES = ['critical', 'serious', 'moderate', 'minor'] as const;

export default function PublicScanPage() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicScanResult | null>(null);

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    const value = url.trim();
    if (!value) return;
    setError(null);
    setLoading(true);
    void api
      .publicScan(value)
      .then((data) => setResult(data))
      .catch((err) => {
        setResult(null);
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  }

  return (
    <div className="app public-scan">
      <header className="topbar">
        <div className="container topbar-inner">
          <a className="brand" href="/" aria-label="AccessPatch home">
            <img className="brand-logo" src="./logo.svg" alt="" width={44} height={44} />
          </a>
          <div className="topbar-actions">
            <a className="btn btn-ghost btn-sm" href="/">
              Sign in
            </a>
          </div>
        </div>
      </header>

      <main className="container main scan-main">
        <header className="page-head scan-head">
          <p className="kicker">Free check · no account needed</p>
          <h1>Scan a page for accessibility issues</h1>
          <p className="lead">
            Enter one public URL. AccessPatch fetches the HTML and checks it for common WCAG
            2.2 AA problems — no account, no install.
          </p>
        </header>

        <section className="panel scan-form-panel">
          <form onSubmit={handleSubmit} className="row scan-form">
            <label htmlFor="public-scan-url">Page URL</label>
            <input
              id="public-scan-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://example.com"
              required
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Scanning…' : 'Scan page'}
            </button>
          </form>
          <p className="muted small">
            Public scans are rate limited, use standard HTTP/HTTPS ports, and skip
            private/internal addresses. This preview runs static HTML rules only.
          </p>
        </section>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {!result && !error && (
          <section className="panel scan-empty">
            <p className="kicker">What you get</p>
            <h2>Rule-level findings in a few seconds</h2>
            <ul className="scan-list">
              <li>
                Issues mapped to WCAG 2.2 AA with severity and the element selector.
              </li>
              <li>
                A count of fixable issues and the fixers AccessPatch can apply in your source.
              </li>
              <li>
                A starting point — sign in or self-host for browser scans, monitoring, pull
                requests, CMS fixes and evidence packs.
              </li>
            </ul>
          </section>
        )}

        {result && (
          <>
            <section className="panel scan-summary">
              <div className="scan-summary-head">
                <div>
                  <p className="kicker">Result</p>
                  <h2 className="scan-url">{result.url}</h2>
                  <p className="muted small">
                    Scanned {new Date(result.scannedAt).toLocaleString()} · static HTML rules
                  </p>
                </div>
                <div className="scan-stats">
                  <div>
                    <span className="stat-num">{result.totalIssues}</span>
                    <span className="stat-label">issues</span>
                  </div>
                  <div>
                    <span className="stat-num">{result.fixableIssues}</span>
                    <span className="stat-label">fixable</span>
                  </div>
                </div>
              </div>
              <div className="scan-severities">
                {SEVERITIES.map((severity) => (
                  <span key={severity} className={`badge sev-${severity}`}>
                    {severity}: {result.bySeverity[severity]}
                  </span>
                ))}
              </div>
              {result.fixes.length > 0 && (
                <p className="muted small scan-fixes">
                  Fixers available: {result.fixes.map((fix) => (
                    <span key={fix} className="badge">
                      {fix}
                    </span>
                  ))}
                </p>
              )}
            </section>

            <section className="panel">
              <h2>Issues</h2>
              {result.totalIssues === 0 ? (
                <div className="empty-state compact">
                  <h3>No issues found with these rules</h3>
                  <p>
                    This preview uses static rules only; a browser scan may find more.
                  </p>
                </div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th>WCAG</th>
                      <th>Severity</th>
                      <th>Fixable</th>
                      <th>Element</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.issues.map((issue, index) => (
                      <tr key={`${issue.ruleId}-${issue.target}-${index}`}>
                        <td>
                          {issue.ruleId}
                          <div className="muted small">{issue.message}</div>
                        </td>
                        <td>{issue.wcag}</td>
                        <td>
                          <span className={`badge sev-${issue.severity}`}>{issue.severity}</span>
                        </td>
                        <td>
                          {issue.fixable ? (
                            <span className="badge status-applied">auto</span>
                          ) : (
                            <span className="badge">manual</span>
                          )}
                        </td>
                        <td className="mono small">{issue.target}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {result.truncated && (
                <p className="muted small">
                  Showing the first {result.issues.length} issues.
                </p>
              )}
            </section>

            <section className="panel scan-cta">
              <p className="kicker">Next step</p>
              <h2>Want the full fix workflow?</h2>
              <p className="muted">
                Create a free account or self-host AccessPatch to run browser scans, track
                regressions, open pull requests or apply CMS fixes, and export evidence.
              </p>
              <div className="row">
                <a className="btn btn-primary" href="/">
                  Sign in / create account
                </a>
                <a
                  className="btn btn-ghost"
                  href="https://github.com/jonkos/accesspatch"
                >
                  View on GitHub
                </a>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
