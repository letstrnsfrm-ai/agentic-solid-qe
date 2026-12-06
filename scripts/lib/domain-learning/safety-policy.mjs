/**
 * Tiered Exploration Safety Policy (`observe-only` | `sandbox-mutate` | `full-e2e`).
 * Enforces runtime browser action & network mutation guardrails against `.agents/domain/safety-policy.json`
 * combined with `ontology.json` `environmentContract` protected records & synthetic prefix rules.
 */
import { loadOntology } from '../ontology/core.mjs';
import {
  FORBIDDEN_PROTO_KEYS,
  assertNoSecretsInObject,
  readSafeWorkspaceJson,
  writeSafeWorkspaceFile,
} from './secret-guard.mjs';

export const SAFETY_POLICY_REL_PATH = '.agents/domain/safety-policy.json';
export const VALID_SAFETY_MODES = new Set(['observe-only', 'sandbox-mutate', 'full-e2e']);
const VALID_API_METHODS = new Set(['*', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const VALID_ROOT_KEYS = new Set([
  'schemaVersion',
  'mode',
  'updatedAt',
  'authRoutes',
  'deniedRoutes',
  'allowedMutateRoutes',
  'deniedApiPatterns',
  'allowedApiPatterns',
  'destructiveKeywords',
  'mutatingKeywords',
  'searchKeywords',
  'syntheticDataPrefix',
  'requireSyntheticPrefix',
  'protectedRecords',
  'routeOverrides',
  'specExemptions',
]);

export const DEFAULT_AUTH_ROUTES = ['/login', '/signin', '/sign-in', '/auth', '/oauth', '/sso', '/logout'];
export const DEFAULT_DESTRUCTIVE_KEYWORDS = [
  'delete',
  'remove',
  'destroy',
  'purge',
  'wipe',
  'drop',
  'cancel',
  'void',
  'refund',
  'wire',
  'transfer',
  'payout',
  'terminate',
  'deactivate',
  'revoke',
  'archive',
  'reset',
];
export const DEFAULT_MUTATING_KEYWORDS = [
  'save',
  'submit',
  'create',
  'add',
  'update',
  'edit',
  'publish',
  'post',
  'approve',
  'reject',
  'confirm',
  'checkout',
  'pay',
  'purchase',
  'invite',
  'assign',
  'send',
  'apply',
];
export const DEFAULT_SEARCH_KEYWORDS = [
  'search',
  'filter',
  'query',
  'find',
  'lookup',
  'sort',
  'rows',
  'keyword',
];
const AUTH_ACTION_HINT_RE = /\b(log ?in|sign ?in|log ?out|sign ?out|username|user ?name|email|password|passcode|otp|mfa|sso|continue|authenticate)\b/i;

export function createDefaultSafetyPolicy({
  mode = 'observe-only',
  syntheticDataPrefix = 'qe-syn-',
  requireSyntheticPrefix = true,
  authRoutes = DEFAULT_AUTH_ROUTES,
  deniedRoutes = [],
  allowedMutateRoutes = [],
  protectedRecords = [],
  routeOverrides = [],
  deniedApiPatterns = [],
  allowedApiPatterns = [],
} = {}) {
  const cleanMode = VALID_SAFETY_MODES.has(mode) ? mode : 'observe-only';
  return {
    schemaVersion: '1.0.0',
    mode: cleanMode,
    updatedAt: new Date().toISOString().slice(0, 10),
    authRoutes: [...authRoutes],
    deniedRoutes: [...deniedRoutes],
    allowedMutateRoutes: [...allowedMutateRoutes],
    deniedApiPatterns: [...deniedApiPatterns],
    allowedApiPatterns: [...allowedApiPatterns],
    destructiveKeywords: [...DEFAULT_DESTRUCTIVE_KEYWORDS],
    mutatingKeywords: [...DEFAULT_MUTATING_KEYWORDS],
    searchKeywords: [...DEFAULT_SEARCH_KEYWORDS],
    syntheticDataPrefix: String(syntheticDataPrefix || 'qe-syn-').trim(),
    requireSyntheticPrefix: Boolean(requireSyntheticPrefix),
    protectedRecords: [...protectedRecords],
    routeOverrides: [...routeOverrides],
  };
}

function normalizePathOnly(raw = '/') {
  const str = String(raw || '/').trim();
  if (!str) return '/';
  if (/^https?:\/\//i.test(str)) {
    try {
      const u = new URL(str);
      return `${u.pathname || '/'}${u.hash || ''}`;
    } catch {
      return '/';
    }
  }
  return str.startsWith('/') ? str : `/${str}`;
}

function routeMatchesPrefix(routePath, prefix) {
  const p = String(prefix || '').trim();
  if (!p) return false;
  if (p === '/') return routePath === '/';
  const normRoute = normalizePathOnly(routePath).toLowerCase();
  const normPref = normalizePathOnly(p).toLowerCase().replace(/\/+$/, '');
  return (
    normRoute === normPref ||
    normRoute.startsWith(`${normPref}/`) ||
    normRoute.startsWith(`${normPref}?`) ||
    normRoute.startsWith(`${normPref}#`)
  );
}

function pathMatchesPattern(urlOrPath, pattern) {
  const normTarget = normalizePathOnly(urlOrPath).split('?')[0].toLowerCase();
  const normPat = String(pattern || '').trim().toLowerCase();
  if (!normPat) return false;
  if (normPat.endsWith('/**')) {
    const base = normPat.slice(0, -3);
    return normTarget === base || normTarget.startsWith(`${base}/`);
  }
  if (normPat.endsWith('*')) {
    const base = normPat.slice(0, -1);
    return normTarget.startsWith(base);
  }
  return normTarget === normPat || normTarget.startsWith(`${normPat}/`);
}

function containsKeyword(text, keywords = []) {
  const hay = String(text || '').toLowerCase();
  if (!hay) return null;
  for (const kw of Array.isArray(keywords) ? keywords : []) {
    const clean = String(kw || '').trim().toLowerCase();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(hay)) {
      return clean;
    }
  }
  return null;
}

export function validateSafetyPolicy(policy) {
  const errors = [];
  const warnings = [];
  const label = `[${SAFETY_POLICY_REL_PATH}]`;

  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    return { valid: false, errors: [`${label} Root must be a JSON object.`], warnings };
  }
  for (const k of Object.getOwnPropertyNames(policy)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) errors.push(`${label} Forbidden prototype key '${k}'.`);
    else if (!VALID_ROOT_KEYS.has(k)) errors.push(`${label} Unknown property '${k}'.`);
  }
  try {
    assertNoSecretsInObject(policy, SAFETY_POLICY_REL_PATH);
  } catch (err) {
    errors.push(`${label} ${err.message}`);
  }
  if (policy.schemaVersion !== '1.0.0') {
    errors.push(`${label} Unsupported schemaVersion '${policy.schemaVersion}' (expected '1.0.0').`);
  }
  if (!VALID_SAFETY_MODES.has(policy.mode)) {
    errors.push(`${label} Invalid mode '${policy.mode}'. Use observe-only, sandbox-mutate, or full-e2e.`);
  }
  if (policy.updatedAt !== undefined && (typeof policy.updatedAt !== 'string' || !DATE_RE.test(policy.updatedAt))) {
    errors.push(`${label} Invalid updatedAt '${policy.updatedAt}'. Expected YYYY-MM-DD.`);
  }
  for (const arrField of ['authRoutes', 'deniedRoutes', 'allowedMutateRoutes', 'destructiveKeywords', 'mutatingKeywords', 'searchKeywords', 'protectedRecords']) {
    if (policy[arrField] !== undefined && (!Array.isArray(policy[arrField]) || policy[arrField].some((x) => typeof x !== 'string' || !x.trim()))) {
      errors.push(`${label} '${arrField}' must be an array of non-empty strings.`);
    }
  }
  for (const patField of ['deniedApiPatterns', 'allowedApiPatterns']) {
    if (policy[patField] !== undefined) {
      if (!Array.isArray(policy[patField])) {
        errors.push(`${label} '${patField}' must be an array.`);
      } else {
        policy[patField].forEach((pat, idx) => {
          if (!pat || typeof pat !== 'object' || Array.isArray(pat)) {
            errors.push(`${label} ${patField}[${idx}] must be an object.`);
            return;
          }
          if (!VALID_API_METHODS.has(pat.method)) {
            errors.push(`${label} ${patField}[${idx}].method '${pat.method}' is invalid.`);
          }
          if (typeof pat.pathPattern !== 'string' || !pat.pathPattern.trim()) {
            errors.push(`${label} ${patField}[${idx}].pathPattern must be a non-empty string.`);
          }
        });
      }
    }
  }
  if (policy.routeOverrides !== undefined) {
    if (!Array.isArray(policy.routeOverrides)) {
      errors.push(`${label} 'routeOverrides' must be an array.`);
    } else {
      policy.routeOverrides.forEach((ov, idx) => {
        if (!ov || typeof ov !== 'object' || Array.isArray(ov)) {
          errors.push(`${label} routeOverrides[${idx}] must be an object.`);
          return;
        }
        if (typeof ov.route !== 'string' || !ov.route.trim()) errors.push(`${label} routeOverrides[${idx}].route is required.`);
        if (!VALID_SAFETY_MODES.has(ov.mode)) errors.push(`${label} routeOverrides[${idx}].mode '${ov.mode}' is invalid.`);
      });
    }
  }
  if (policy.mode === 'full-e2e' && !policy.syntheticDataPrefix) {
    warnings.push(`${label} full-e2e mode has no syntheticDataPrefix configured; consider setting one for trace hygiene.`);
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function loadSafetyPolicy(rootDir = process.cwd()) {
  const res = readSafeWorkspaceJson(rootDir, SAFETY_POLICY_REL_PATH);
  if (!res.exists || !res.data) {
    return { exists: res.exists, path: SAFETY_POLICY_REL_PATH, policy: null, parseError: res.parseError };
  }
  const merged = structuredClone(res.data);
  const loadedOnt = loadOntology(rootDir);
  const ec = loadedOnt?.ontology?.environmentContract;
  if (ec && typeof ec === 'object') {
    const ecProtected = Array.isArray(ec.protectedRecords) ? ec.protectedRecords.map((r) => r?.identifier).filter(Boolean) : [];
    if (ecProtected.length > 0) {
      merged.protectedRecords = [...new Set([...(Array.isArray(merged.protectedRecords) ? merged.protectedRecords : []), ...ecProtected])];
    }
    if (!merged.syntheticDataPrefix && ec.syntheticData?.prefix) {
      merged.syntheticDataPrefix = ec.syntheticData.prefix;
    }
  }
  return { exists: true, path: SAFETY_POLICY_REL_PATH, policy: merged, parseError: null };
}

export function saveSafetyPolicy(rootDir = process.cwd(), policy, { dryRun = false } = {}) {
  const check = validateSafetyPolicy(policy);
  if (!check.valid) return { ok: false, errors: check.errors, warnings: check.warnings };
  if (!dryRun) {
    writeSafeWorkspaceFile(rootDir, SAFETY_POLICY_REL_PATH, `${JSON.stringify(policy, null, 2)}\n`, SAFETY_POLICY_REL_PATH);
  }
  return { ok: true, written: !dryRun, dryRun, path: SAFETY_POLICY_REL_PATH, policy, warnings: check.warnings };
}

export function updateSafetyPolicy(rootDir = process.cwd(), patch = {}, { dryRun = false } = {}) {
  const loaded = readSafeWorkspaceJson(rootDir, SAFETY_POLICY_REL_PATH);
  if (loaded.parseError) return { ok: false, errors: [loaded.parseError], warnings: [] };
  const base = loaded.exists && loaded.data ? structuredClone(loaded.data) : createDefaultSafetyPolicy();
  base.updatedAt = new Date().toISOString().slice(0, 10);
  if (patch.mode) base.mode = patch.mode;
  if (patch.syntheticDataPrefix) base.syntheticDataPrefix = patch.syntheticDataPrefix;
  if (typeof patch.requireSyntheticPrefix === 'boolean') base.requireSyntheticPrefix = patch.requireSyntheticPrefix;
  for (const listField of ['authRoutes', 'deniedRoutes', 'allowedMutateRoutes', 'protectedRecords']) {
    if (Array.isArray(patch[listField]) && patch[listField].length > 0) {
      base[listField] = [...new Set([...(base[listField] || []), ...patch[listField]])];
    }
  }
  if (Array.isArray(patch.routeOverrides)) {
    const map = new Map((base.routeOverrides || []).map((o) => [o.route, o]));
    for (const ov of patch.routeOverrides) {
      if (ov?.route) map.set(ov.route, ov);
    }
    base.routeOverrides = [...map.values()];
  }
  return saveSafetyPolicy(rootDir, base, { dryRun });
}

export function resolveEffectiveSafetyMode(policy, { route = '/', cliMode = '' } = {}) {
  if (cliMode) {
    if (!VALID_SAFETY_MODES.has(cliMode)) {
      throw new Error(`Invalid safety mode '${cliMode}'. Use observe-only, sandbox-mutate, or full-e2e.`);
    }
    return cliMode;
  }
  const routePath = normalizePathOnly(route);
  let bestOverride = null;
  for (const ov of Array.isArray(policy?.routeOverrides) ? policy.routeOverrides : []) {
    if (ov?.route && routeMatchesPrefix(routePath, ov.route)) {
      if (!bestOverride || ov.route.length > bestOverride.route.length) bestOverride = ov;
    }
  }
  return bestOverride?.mode || policy?.mode || 'observe-only';
}

export function evaluateExploreActionSafety(
  policy,
  { action, target = '', targetMeta = null, value = '', pageRoute = '/', currentUrl = '', cliMode = '', allowDestructive = false } = {}
) {
  const effectivePolicy = policy || createDefaultSafetyPolicy({ mode: cliMode || 'observe-only' });
  const activeRoute = action === 'goto' ? normalizePathOnly(target) : normalizePathOnly(currentUrl || pageRoute);
  const mode = resolveEffectiveSafetyMode(effectivePolicy, { route: activeRoute, cliMode });
  const labelText = [target, targetMeta?.name, targetMeta?.hint, targetMeta?.rawLine].filter(Boolean).join(' ');
  const act = String(action || '').toLowerCase();

  for (const denied of effectivePolicy.deniedRoutes || []) {
    if (routeMatchesPrefix(activeRoute, denied)) {
      return { allowed: false, mode, rule: 'denied-route', reason: `Route '${activeRoute}' matches deniedRoutes ('${denied}').`, suggestion: `Avoid denied route '${denied}' or update safety-policy.json.` };
    }
  }
  if (['hover', 'wait', 'assert', 'refresh', 'snapshot'].includes(act)) {
    return { allowed: true, mode, rule: 'read-only-action', reason: `Action '${act}' is read-only.`, suggestion: '' };
  }

  const protectedList = Array.isArray(effectivePolicy.protectedRecords) ? effectivePolicy.protectedRecords : [];
  if (!allowDestructive && protectedList.length > 0 && act !== 'goto') {
    const combined = `${labelText} ${value || ''}`.toLowerCase();
    const hit = protectedList.find((rec) => rec && combined.includes(String(rec).toLowerCase()));
    if (hit) {
      return { allowed: false, mode, rule: 'protected-record', reason: `Action touches protected record '${hit}'.`, suggestion: `Use synthetic record '${effectivePolicy.syntheticDataPrefix || 'qe-syn-'}...' or pass --confirm-action.` };
    }
  }

  const isAuthRoute = (effectivePolicy.authRoutes || DEFAULT_AUTH_ROUTES).some((r) => routeMatchesPrefix(activeRoute, r));
  const isAuthAction = isAuthRoute || AUTH_ACTION_HINT_RE.test(labelText);
  const destructiveKw = containsKeyword(labelText, effectivePolicy.destructiveKeywords || DEFAULT_DESTRUCTIVE_KEYWORDS);
  const mutatingKw = containsKeyword(labelText, effectivePolicy.mutatingKeywords || DEFAULT_MUTATING_KEYWORDS);
  const searchKw = containsKeyword(labelText, effectivePolicy.searchKeywords || DEFAULT_SEARCH_KEYWORDS) || targetMeta?.role === 'searchbox';

  if (mode === 'observe-only') {
    if (act === 'goto') return { allowed: true, mode, rule: 'observe-only-nav', reason: 'Navigation allowed.', suggestion: '' };
    if (isAuthAction && !destructiveKw) return { allowed: true, mode, rule: 'auth-route-allowed', reason: 'Authentication flow allowed.', suggestion: '' };
    if (['fill', 'type', 'select', 'check', 'uncheck'].includes(act)) {
      if (searchKw) return { allowed: true, mode, rule: 'observe-only-search', reason: 'Search/filter input allowed.', suggestion: '' };
      return { allowed: false, mode, rule: 'observe-only-input', reason: `Input '${act}' blocked in observe-only mode for non-search control '${labelText || target}'.`, suggestion: `npx cortex learn safety set --route ${activeRoute} --mode sandbox-mutate` };
    }
    if ((act === 'click' || act === 'press') && !allowDestructive) {
      if (destructiveKw || mutatingKw || (act === 'press' && String(target || '').toLowerCase() === 'enter' && !searchKw)) {
        return { allowed: false, mode, rule: 'observe-only-mutation', reason: `Potentially mutating '${act}' (${destructiveKw || mutatingKw || 'Enter'}) blocked in observe-only mode.`, suggestion: `npx cortex learn safety set --route ${activeRoute} --mode sandbox-mutate` };
      }
    }
    return { allowed: true, mode, rule: 'observe-only-safe-click', reason: 'Non-mutating navigation/read click allowed.', suggestion: '' };
  }

  if (mode === 'sandbox-mutate') {
    if (act === 'goto') return { allowed: true, mode, rule: 'sandbox-nav', reason: 'Navigation allowed.', suggestion: '' };
    const allowMutate = Array.isArray(effectivePolicy.allowedMutateRoutes) ? effectivePolicy.allowedMutateRoutes : [];
    if (!isAuthAction && !searchKw && allowMutate.length > 0 && !allowMutate.some((r) => routeMatchesPrefix(activeRoute, r)) && !allowDestructive) {
      return { allowed: false, mode, rule: 'route-not-allowlisted', reason: `Mutation on '${activeRoute}' is outside allowedMutateRoutes.`, suggestion: `npx cortex learn safety set --allow-route ${activeRoute}` };
    }
    if ((act === 'click' || act === 'press') && destructiveKw && !allowDestructive) {
      return { allowed: false, mode, rule: 'sandbox-destructive-blocked', reason: `Destructive keyword '${destructiveKw}' blocked in sandbox-mutate mode.`, suggestion: 'Re-run with --confirm-action after engineer confirmation.' };
    }
    const prefix = String(effectivePolicy.syntheticDataPrefix || '').trim();
    if (effectivePolicy.requireSyntheticPrefix !== false && prefix && (act === 'fill' || act === 'type')) {
      const val = String(value || '').trim();
      const exempt = !val || isAuthAction || searchKw || val.startsWith('$') || /^https?:\/\//i.test(val) || /^\d+(?:[.,]\d+)?$/.test(val) || /^\d{4}-\d{2}-\d{2}$/.test(val);
      if (!exempt && !val.toLowerCase().startsWith(prefix.toLowerCase())) {
        return { allowed: false, mode, rule: 'synthetic-prefix-required', reason: `Input '${val}' must use synthetic prefix '${prefix}' in sandbox-mutate mode.`, suggestion: `Use '${prefix}${val}' or disable requireSyntheticPrefix.` };
      }
    }
    return { allowed: true, mode, rule: 'sandbox-mutate-allowed', reason: 'Action allowed in sandbox-mutate mode.', suggestion: '' };
  }

  return { allowed: true, mode, rule: 'full-e2e-allowed', reason: 'Action allowed in full-e2e mode.', suggestion: '' };
}

export function evaluateNetworkRequestSafety(
  policy,
  { method = 'GET', url = '', pageRoute = '/', cliMode = '', allowDestructive = false } = {}
) {
  const effectivePolicy = policy || createDefaultSafetyPolicy({ mode: cliMode || 'observe-only' });
  const reqMethod = String(method || 'GET').toUpperCase();
  const urlPath = normalizePathOnly(url);
  const activeRoute = normalizePathOnly(pageRoute || urlPath);
  const mode = resolveEffectiveSafetyMode(effectivePolicy, { route: activeRoute, cliMode });

  for (const denied of effectivePolicy.deniedRoutes || []) {
    if (routeMatchesPrefix(urlPath, denied)) {
      return { allowed: false, mode, rule: 'denied-route', reason: `Network URL '${urlPath}' hits denied route '${denied}'.`, suggestion: 'Remove or update deniedRoutes.' };
    }
  }
  for (const pat of effectivePolicy.deniedApiPatterns || []) {
    if ((pat.method === '*' || pat.method === reqMethod) && pathMatchesPattern(urlPath, pat.pathPattern)) {
      return { allowed: false, mode, rule: 'denied-api-pattern', reason: pat.reason || `${reqMethod} ${urlPath} matches deniedApiPatterns '${pat.pathPattern}'.`, suggestion: 'Blocked by safety policy.' };
    }
  }
  if (SAFE_HTTP_METHODS.has(reqMethod)) {
    return { allowed: true, mode, rule: 'safe-http-method', reason: `${reqMethod} is read-only.`, suggestion: '' };
  }
  for (const pat of effectivePolicy.allowedApiPatterns || []) {
    if ((pat.method === '*' || pat.method === reqMethod) && pathMatchesPattern(urlPath, pat.pathPattern)) {
      return { allowed: true, mode, rule: 'allowed-api-pattern', reason: `${reqMethod} ${urlPath} explicitly allowlisted.`, suggestion: '' };
    }
  }
  const isAuthReq = (effectivePolicy.authRoutes || DEFAULT_AUTH_ROUTES).some((r) => routeMatchesPrefix(activeRoute, r) || routeMatchesPrefix(urlPath, r));
  if (isAuthReq || /\/(login|signin|auth|token|session|logout)\b/i.test(urlPath)) {
    return { allowed: true, mode, rule: 'auth-api-allowed', reason: 'Auth network call allowed.', suggestion: '' };
  }
  if (mode === 'observe-only') {
    return { allowed: false, mode, rule: 'observe-only-network', reason: `Mutating request ${reqMethod} ${urlPath} blocked in observe-only mode.`, suggestion: `npx cortex learn safety set --route ${activeRoute} --mode sandbox-mutate` };
  }
  if (mode === 'sandbox-mutate') {
    if (reqMethod === 'DELETE' && !allowDestructive) {
      return { allowed: false, mode, rule: 'sandbox-delete-blocked', reason: `DELETE ${urlPath} blocked in sandbox-mutate mode.`, suggestion: 'Allow specific teardown endpoint in allowedApiPatterns or confirm.' };
    }
    const allowMutate = Array.isArray(effectivePolicy.allowedMutateRoutes) ? effectivePolicy.allowedMutateRoutes : [];
    if (allowMutate.length > 0 && !allowMutate.some((r) => routeMatchesPrefix(activeRoute, r) || routeMatchesPrefix(urlPath, r)) && !allowDestructive) {
      return { allowed: false, mode, rule: 'route-not-allowlisted', reason: `${reqMethod} ${urlPath} outside allowedMutateRoutes.`, suggestion: `npx cortex learn safety set --allow-route ${activeRoute}` };
    }
  }
  return { allowed: true, mode, rule: `${mode}-network-allowed`, reason: `${reqMethod} allowed.`, suggestion: '' };
}

export function buildPlaywrightSafetyRouteHandler(
  policy,
  { getPageRoute = () => '/', cliMode = '', allowDestructive = false, onBlocked = null } = {}
) {
  return async (route) => {
    const req = route.request();
    const decision = evaluateNetworkRequestSafety(policy, {
      method: req.method(),
      url: req.url(),
      pageRoute: typeof getPageRoute === 'function' ? getPageRoute(req) : '/',
      cliMode,
      allowDestructive,
    });
    if (!decision.allowed) {
      if (typeof onBlocked === 'function') await onBlocked(decision, req);
      await route.abort('blockedbyclient');
      return decision;
    }
    await route.continue();
    return decision;
  };
}

export function assertExploreStartSafe(rootDir, { url = '', safetyMode = '' } = {}) {
  const loaded = loadSafetyPolicy(rootDir);
  if (loaded.parseError) throw new Error(loaded.parseError);
  if (!loaded.exists && !safetyMode) return { allowed: true };
  const decision = evaluateExploreActionSafety(loaded.policy, { action: 'goto', target: url, currentUrl: url, cliMode: safetyMode });
  if (!decision.allowed) {
    throw new Error(`Safety Policy Blocked (${decision.mode}): ${decision.reason} -> ${decision.suggestion}`);
  }
  return decision;
}

export function assertExploreActionSafe(rootDir, { state = {}, action, target = '', value = '', refMap = null, confirmAction = false } = {}) {
  const loaded = loadSafetyPolicy(rootDir);
  if (loaded.parseError) throw new Error(loaded.parseError);
  const cliMode = state?.safetyMode || '';
  if (!loaded.exists && !cliMode) return { allowed: true };
  let pageRoute = '/';
  try {
    pageRoute = new URL(state?.url || 'http://localhost/').pathname || '/';
  } catch {
    pageRoute = '/';
  }
  const targetMeta = refMap && typeof refMap.get === 'function' ? refMap.get(target) || null : null;
  const decision = evaluateExploreActionSafety(loaded.policy, {
    action,
    target,
    targetMeta,
    value,
    pageRoute,
    currentUrl: state?.url || pageRoute,
    cliMode,
    allowDestructive: confirmAction,
  });
  if (!decision.allowed) {
    throw new Error(`Safety Policy Blocked (${decision.mode}): ${decision.reason} -> ${decision.suggestion}`);
  }
  return decision;
}
