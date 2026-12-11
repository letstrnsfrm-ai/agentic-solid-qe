/**
 * Helpers for authenticated live shard discovery (`scripts/lib/discovery-auth-helpers.mjs`).
 *
 * Extracts matching-origin session cookies from `.auth/admin.json` or `.auth/standard.json`
 * and filters out login/signup/database-manager utility links during Stage 0 discovery.
 */
import fs from 'node:fs';
import path from 'node:path';

const AUTH_UTILITY_ROUTE_RE =
  /^\/(?:web\/(?:login|signup|reset_password|database(?:\/.*)?)|logout|signout|sign-out|register|forgot-password|reset-password)(?:\/|$)/i;

export function isAuthUtilityRoute(routePath = '') {
  return AUTH_UTILITY_ROUTE_RE.test(String(routePath || '').trim());
}

export function loadDiscoveryCookieHeader(rootDir, targetHostname) {
  const host = String(targetHostname || '').toLowerCase();
  for (const relAuth of ['.auth/admin.json', '.auth/standard.json']) {
    const absAuth = path.join(rootDir, relAuth);
    if (!fs.existsSync(absAuth)) continue;
    try {
      const parsedAuth = JSON.parse(fs.readFileSync(absAuth, 'utf8'));
      const cookies = Array.isArray(parsedAuth?.cookies) ? parsedAuth.cookies : [];
      const matching = cookies.filter((c) => {
        if (!c?.name || c?.value === undefined) return false;
        const domain = String(c.domain || '').replace(/^\./, '').toLowerCase();
        return !domain || host === domain || host.endsWith(`.${domain}`);
      });
      if (matching.length > 0) {
        return matching.map((c) => `${c.name}=${c.value}`).join('; ');
      }
    } catch {
      /* ignore malformed auth file */
    }
  }
  return '';
}
