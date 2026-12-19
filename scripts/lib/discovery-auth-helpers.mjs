/**
 * Helpers for authenticated live shard discovery (`scripts/lib/discovery-auth-helpers.mjs`).
 *
 * Extracts matching-origin session cookies from `.auth/admin.json` or `.auth/standard.json`
 * and filters out login/signup/database-manager utility links during Stage 0 discovery.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const AUTH_UTILITY_ROUTE_RE =
  /^\/(?:web\/(?:login|signup|reset_password|database(?:\/.*)?)|logout|signout|sign-out|register|forgot-password|reset-password)(?:\/|$)/i;
const SAFE_COOKIE_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const NON_VISIBLE_ASCII_RE = /[^\x20-\x7e]/g;
const MAX_AUTH_FILE_BYTES = 1024 * 1024; // 1 MB cap

export function isAuthUtilityRoute(routePath = '') {
  return AUTH_UTILITY_ROUTE_RE.test(String(routePath || '').trim());
}

function isLoopbackHost(host) {
  const bare = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  return bare === 'localhost' || bare === '127.0.0.1' || bare === '::1';
}

function matchesCookieDomainStrict(cookieDomain, targetHost) {
  const normalizedTarget = String(targetHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const normalizedCookie = String(cookieDomain || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/^\.+/, '').replace(/\.+$/, '');
  if (!normalizedTarget || !normalizedCookie) return false;
  if (normalizedTarget === normalizedCookie) return true;
  if (net.isIP(normalizedTarget) !== 0 || net.isIP(normalizedCookie) !== 0) return false;
  if (!normalizedCookie.includes('.')) return false;
  return normalizedTarget.endsWith(`.${normalizedCookie}`);
}

export function loadDiscoveryCookieHeader(rootDir, targetHostname, { protocol = 'https:' } = {}) {
  const host = String(targetHostname || '').toLowerCase();
  const isHttps = String(protocol || 'https:').toLowerCase() === 'https:';
  const nowSeconds = Date.now() / 1000;
  const authDir = path.resolve(rootDir, '.auth');
  try {
    if (fs.existsSync(authDir) && fs.lstatSync(authDir).isSymbolicLink()) return '';
  } catch {
    return '';
  }
  for (const relAuth of ['.auth/admin.json', '.auth/standard.json']) {
    const absAuth = path.resolve(rootDir, relAuth);
    if (!fs.existsSync(absAuth)) continue;
    try {
      const st = fs.lstatSync(absAuth);
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_AUTH_FILE_BYTES) continue;
      const parsedAuth = JSON.parse(fs.readFileSync(absAuth, 'utf8'));
      let primaryOriginHost = '';
      if (parsedAuth?.origins?.[0]?.origin) {
        try {
          primaryOriginHost = new URL(parsedAuth.origins[0].origin).hostname;
        } catch {
          primaryOriginHost = '';
        }
      }
      const cookies = Array.isArray(parsedAuth?.cookies) ? parsedAuth.cookies : [];
      const matching = cookies.filter((c) => {
        if (!c || !SAFE_COOKIE_NAME_RE.test(String(c.name || '')) || c.value === undefined) return false;
        if (typeof c.expires === 'number' && c.expires > 0 && c.expires < nowSeconds) return false;
        if (c.secure && !isHttps && !isLoopbackHost(host)) return false;
        return matchesCookieDomainStrict(c.domain || primaryOriginHost, host);
      });
      if (matching.length > 0) {
        const serialized = matching
          .map((c) => [c.name, String(c.value ?? '').replace(NON_VISIBLE_ASCII_RE, '').replace(/;/g, '').trim()])
          .filter(([, val]) => val.length > 0)
          .map(([name, val]) => `${name}=${val}`)
          .join('; ');
        if (serialized) return serialized;
      }
    } catch {
      /* ignore malformed auth file */
    }
  }
  return '';
}
