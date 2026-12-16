import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { fixers, scanHtml } from '@accesspatch/core';
import type { Severity } from '@accesspatch/core';

export class InvalidScanUrlError extends Error {}
export class ScanFetchError extends Error {}

const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 4;

function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 0 && parts[2] === 2) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && parts[2] === 100) ||
    (a === 203 && b === 0 && parts[2] === 113) ||
    a >= 224
  );
}

function isPrivateIpv6(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true;
  if (/^ff[0-9a-f]{2}:/.test(normalized)) return true;
  if (normalized.startsWith('2001:db8:')) return true;
  return false;
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}

export async function validateScanUrl(raw: string, allowPrivate = false): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new InvalidScanUrlError('Enter a valid URL starting with http:// or https://');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InvalidScanUrlError('Only http:// and https:// URLs can be scanned');
  }
  if (url.username || url.password) {
    throw new InvalidScanUrlError('URLs with embedded credentials are not allowed');
  }
  if (!allowPrivate && url.port && url.port !== '80' && url.port !== '443') {
    throw new InvalidScanUrlError('Only standard HTTP/HTTPS ports can be scanned');
  }
  if (url.toString().length > 2048) {
    throw new InvalidScanUrlError('URL is too long');
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) throw new InvalidScanUrlError('URL must include a hostname');

  if (!allowPrivate) {
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.home.arpa')
    ) {
      throw new InvalidScanUrlError('This URL is not allowed for public scanning');
    }
    if (isIP(hostname)) {
      if (isPrivateAddress(hostname)) {
        throw new InvalidScanUrlError('Private and internal addresses cannot be scanned');
      }
    } else {
      let addresses: Array<{ address: string }>;
      try {
        addresses = await lookup(hostname, { all: true, verbatim: true });
      } catch {
        throw new InvalidScanUrlError('Could not resolve that hostname');
      }
      if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
        throw new InvalidScanUrlError('Private and internal addresses cannot be scanned');
      }
    }
  }

  return url;
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ScanFetchError('Page is too large to scan');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export interface PublicScanFetchOptions {
  allowPrivate?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

export async function fetchPublicHtml(
  rawUrl: string,
  options: PublicScanFetchOptions = {},
): Promise<{ url: string; html: string }> {
  const allowPrivate = options.allowPrivate ?? false;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? MAX_BYTES;

  let current = await validateScanUrl(rawUrl, allowPrivate);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    let response: Response;
    try {
      response = await fetchImpl(current, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'user-agent': 'AccessPatch public scanner (+https://github.com/jonkos/accesspatch)',
        },
      });
    } catch {
      throw new ScanFetchError('Could not fetch that URL');
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new ScanFetchError('The site returned an invalid redirect');
      if (redirects === MAX_REDIRECTS) throw new ScanFetchError('Too many redirects');
      current = await validateScanUrl(new URL(location, current).toString(), allowPrivate);
      continue;
    }
    if (!response.ok) {
      throw new ScanFetchError(`The site responded with HTTP ${response.status}`);
    }
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      throw new ScanFetchError('That URL does not return an HTML page');
    }
    const html = await readLimitedText(response, maxBytes);
    return { url: current.toString(), html };
  }
  throw new ScanFetchError('Too many redirects');
}

export interface PublicScanIssue {
  ruleId: string;
  wcag: string;
  severity: Severity;
  message: string;
  target: string;
  fixable: boolean;
}

export interface PublicScanResult {
  url: string;
  scannedAt: string;
  totalIssues: number;
  fixableIssues: number;
  bySeverity: Record<Severity, number>;
  issues: PublicScanIssue[];
  truncated: boolean;
  fixes: string[];
}

const MAX_PUBLIC_ISSUES = 50;

export async function scanPublicUrl(
  rawUrl: string,
  options: PublicScanFetchOptions = {},
): Promise<PublicScanResult> {
  const { url, html } = await fetchPublicHtml(rawUrl, options);
  const issues = scanHtml(html);
  const fixableIds = new Set(fixers.map((fixer) => fixer.id));
  const bySeverity: Record<Severity, number> = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  for (const issue of issues) {
    bySeverity[issue.severity] += 1;
  }
  const fixes = [
    ...new Set(
      issues
        .filter((issue) => issue.fixable && fixableIds.has(issue.ruleId))
        .map((issue) => issue.ruleId),
    ),
  ];
  return {
    url,
    scannedAt: new Date().toISOString(),
    totalIssues: issues.length,
    fixableIssues: issues.filter((issue) => issue.fixable).length,
    bySeverity,
    issues: issues.slice(0, MAX_PUBLIC_ISSUES).map((issue) => ({
      ruleId: issue.ruleId,
      wcag: issue.wcag,
      severity: issue.severity,
      message: issue.message,
      target: issue.target,
      fixable: issue.fixable,
    })),
    truncated: issues.length > MAX_PUBLIC_ISSUES,
    fixes,
  };
}
