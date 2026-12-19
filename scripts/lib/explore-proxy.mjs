/**
 * Proxy & TLS helper for `scripts/explore-session.mjs` (`agent-browser` invocations).
 * Mirrors `playwright.config.ts` safety rules so sandboxed/corporate-proxy teams can
 * run `npx cortex explore` seamlessly without abandoning Session Tapes.
 */

export function resolveExploreProxyUrl(env = process.env) {
  const candidate = String(env.PLAYWRIGHT_PROXY || '').trim();
  if (!candidate) return undefined;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid PLAYWRIGHT_PROXY URL. Expected a valid http:// or https:// URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid PLAYWRIGHT_PROXY protocol '${parsed.protocol}'. Only http: and https: are allowed.`);
  }
  return candidate;
}

export function shouldIgnoreHttpsErrors(env = process.env) {
  const isCI = Boolean(env.CI || env.TF_BUILD);
  return env.IGNORE_HTTPS_ERRORS === '1' && (!isCI || env.ALLOW_CI_INSECURE_TLS === '1');
}

export function buildAgentBrowserNetworkFlags(env = process.env) {
  const flags = [];
  const proxyUrl = resolveExploreProxyUrl(env);
  if (proxyUrl) {
    const parsed = new URL(proxyUrl);
    // Avoid exposing embedded proxy credentials in process argv (/proc/<pid>/cmdline);
    // credential-bearing proxies are passed via HTTP_PROXY/HTTPS_PROXY env vars instead.
    if (!parsed.username && !parsed.password) {
      flags.push('--proxy', proxyUrl);
    }
  }
  if (shouldIgnoreHttpsErrors(env)) {
    flags.push('--ignore-https-errors');
  }
  return flags;
}

export function buildAgentBrowserEnv(env = process.env) {
  const proxyUrl = resolveExploreProxyUrl(env);
  if (!proxyUrl) return env;
  return {
    ...env,
    HTTP_PROXY: env.HTTP_PROXY || proxyUrl,
    HTTPS_PROXY: env.HTTPS_PROXY || proxyUrl,
  };
}
