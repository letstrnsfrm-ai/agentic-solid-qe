import type { SecurityFinding } from './nfr.types';

export interface StorageEntry {
  readonly storage: 'localStorage' | 'sessionStorage';
  readonly key: string;
  readonly value: string;
}

export function parseUrlSafe(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

export function isLocalhostUrl(rawUrl: string): boolean {
  const host = parseUrlSafe(rawUrl)?.hostname.toLowerCase() ?? '';
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

const SCRIPT_DIRECTIVES = new Set(['default-src', 'script-src', 'script-src-elem']);
const WILDCARD_DIRECTIVES = new Set(['default-src', 'script-src', 'script-src-elem', 'object-src']);

/**
 * Pure CSP strength evaluator (zero dependencies, zero expect()).
 * Audits unsafe-eval, unsafe-inline (without nonce/hash), and standalone wildcard sources.
 */
export function auditCspStrength(cspHeader: string | undefined): SecurityFinding[] {
  if (!cspHeader || !cspHeader.trim()) return [];
  const findings: SecurityFinding[] = [];
  const seen = new Set<string>();
  const add = (rule: string, directive: string, severity: SecurityFinding['severity'], message: string) => {
    const key = `${rule}:${directive}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ category: 'csp', rule, severity, message });
  };

  for (const rawDirective of cspHeader.split(';')) {
    const tokens = rawDirective.trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 2) continue;
    const directive = tokens[0].toLowerCase();
    const sources = tokens.slice(1).map((s) => s.toLowerCase());
    const hasNonceOrHash = sources.some((s) => /^'(?:nonce-|sha256-|sha384-|sha512-)/.test(s));

    if (SCRIPT_DIRECTIVES.has(directive) && sources.includes("'unsafe-eval'")) {
      add('csp-unsafe-eval', directive, 'hard-fail', `CSP directive '${directive}' permits 'unsafe-eval'.`);
    }
    if (SCRIPT_DIRECTIVES.has(directive) && sources.includes("'unsafe-inline'") && !hasNonceOrHash) {
      add('csp-unsafe-inline', directive, 'hard-fail', `CSP directive '${directive}' permits 'unsafe-inline' without a nonce or hash.`);
    }
    if (directive === 'style-src' && sources.includes("'unsafe-inline'") && !hasNonceOrHash) {
      add('csp-unsafe-inline-style', directive, 'warning', `CSP directive 'style-src' permits 'unsafe-inline'.`);
    }
    if (WILDCARD_DIRECTIVES.has(directive) && sources.includes('*')) {
      add('csp-wildcard-source', directive, 'hard-fail', `CSP directive '${directive}' allows wildcard '*' source.`);
    }
  }
  return findings;
}

const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/i;
const AWS_KEY_RE = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/;
const API_KEY_RE = /\b(?:sk_(?:live|test)_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})\b/;
const PRIVATE_KEY_RE = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;
const SENSITIVE_KEY_RE = /(?:^|[_.-])(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret)(?:$|[_.-])/i;
const TRIVIAL_VALUE_RE = /^(?:true|false|null|undefined)$/i;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;

/**
 * Pure browser storage secret/JWT/PII leak auditor (zero dependencies, zero expect()).
 * Never exposes raw secret values in finding messages.
 */
export function auditStorageEntries(entries: readonly StorageEntry[]): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const seen = new Set<string>();
  const add = (
    rule: string,
    entry: StorageEntry,
    severity: SecurityFinding['severity'],
    detail: string
  ) => {
    if (findings.length >= 15) return;
    const dedupe = `${rule}:${entry.storage}:${entry.key}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    findings.push({
      category: 'storage',
      rule,
      severity,
      message: `${entry.storage}['${entry.key}'] ${detail}`,
    });
  };

  for (const entry of entries) {
    if (findings.length >= 15) break;
    const val = entry.value ?? '';
    const trimmed = val.trim();
    if (!trimmed) continue;

    if (JWT_RE.test(val)) {
      add('storage-jwt-leak', entry, 'hard-fail', 'stores a JWT token in web storage.');
    }
    if (BEARER_RE.test(val)) {
      add('storage-bearer-token', entry, 'hard-fail', 'stores a Bearer credential in web storage.');
    }
    if (AWS_KEY_RE.test(val) || API_KEY_RE.test(val) || PRIVATE_KEY_RE.test(val)) {
      add('storage-api-key-leak', entry, 'hard-fail', 'stores an API or private key credential in web storage.');
    }
    if (SENSITIVE_KEY_RE.test(entry.key) && trimmed.length >= 8 && !TRIVIAL_VALUE_RE.test(trimmed)) {
      add('storage-sensitive-key', entry, 'hard-fail', 'stores a non-trivial value under a sensitive credential key.');
    }
    if (SSN_RE.test(val)) {
      add('storage-pii-ssn', entry, 'hard-fail', 'contains SSN-like PII in web storage.');
    }
    if (EMAIL_RE.test(val)) {
      add('storage-pii-email', entry, 'warning', 'contains an email address (PII) in web storage.');
    }
  }
  return findings;
}

export function readBrowserStorageEntries(): StorageEntry[] {
  const out: StorageEntry[] = [];
  const readStore = (name: 'localStorage' | 'sessionStorage') => {
    try {
      const store = window[name];
      if (!store) return;
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key !== null) out.push({ storage: name, key, value: String(store.getItem(key) ?? '').slice(0, 4096) });
      }
    } catch { /* opaque origin or storage disabled */ }
  };
  readStore('localStorage');
  readStore('sessionStorage');
  return out;
}
