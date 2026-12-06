/**
 * Learn Safety Policy -> Playwright Spec Audit Bridge (`scripts/lib/audit-safety-bridge.mjs`).
 * Reconciles `.agents/domain/safety-policy.json` (`observe-only` mode) with mutating
 * Playwright specs:
 *   - Auth-only calls (`login`, `signIn`, `logout`) are exempt (matching `authRoutes`).
 *   - Valid `// @safety-exception: <reason>` + `try/finally` revert/teardown (or matching
 *     `specExemptions[]` entry) clears the check cleanly.
 *   - Invalid/unreverted exceptions, mutations touching `protectedRecords`, or policies with
 *     `enforceInAudit: true` emit blocking violations.
 *   - Other undeclared mutations under `observe-only` emit non-blocking advisories so
 *     enabling exploration-time `observe-only` does not break pre-existing E2E specs.
 */
import fs from 'node:fs';
import path from 'node:path';

const SAFETY_POLICY_REL = '.agents/domain/safety-policy.json';
const SAFETY_EXCEPTION_RE = /@safety-exception\s*:\s*([^\r\n*]+)/i;
const REVERT_OR_TEARDOWN_RE = /\bfinally\s*\{|\bteardown(?:All)?\s*\(|\brevert[A-Za-z0-9_]*\s*\(/i;
const DOMAIN_MUTATION_CALL_RE =
  /\.((?:create|add|submit|save|register|update|edit|delete|remove|seed|checkout|completeCheckout|placeOrder|invite|upload)[A-Za-z0-9_]*)\s*\(\s*[^)\s]/g;
const HTTP_WRITE_RE = /\.(?:post|put|patch|delete|postJson|deleteJson)\s*\(/;

function loadSafetyPolicyQuiet(root) {
  const fullPath = path.join(root, SAFETY_POLICY_REL);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function normRel(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function specMutatesDomainState(codeOnly) {
  if (HTTP_WRITE_RE.test(codeOnly)) return true;
  DOMAIN_MUTATION_CALL_RE.lastIndex = 0;
  for (const m of codeOnly.matchAll(DOMAIN_MUTATION_CALL_RE)) {
    if (!/(?:filter|search)/i.test(m[1])) return true;
  }
  return false;
}

function findMatchingExemption(policy, specRel) {
  const list = Array.isArray(policy?.specExemptions) ? policy.specExemptions : [];
  const target = normRel(specRel);
  return list.find((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const file = normRel(entry.file);
    const reason = String(entry.reason || '').trim();
    if (!file || reason.length < 5) return false;
    return file.endsWith('/') ? target.startsWith(file) : target === file;
  });
}

function findReferencedProtectedRecord(policy, codeOnly) {
  const list = Array.isArray(policy?.protectedRecords) ? policy.protectedRecords : [];
  const lower = codeOnly.toLowerCase();
  for (const rec of list) {
    const token = String(rec || '').trim();
    if (token.length >= 3 && lower.includes(token.toLowerCase())) return token;
  }
  return null;
}

/**
 * Checks a single spec file against `.agents/domain/safety-policy.json`.
 * Returns `{ violations: string[], warnings: string[] }`.
 */
export function auditSpecSafetyBridge(root, specRel, rawContent, { stripComments } = {}) {
  const result = { violations: [], warnings: [] };
  if (/\.setup\.ts$/.test(specRel)) return result;
  const policy = loadSafetyPolicyQuiet(root);
  if (!policy || policy.mode !== 'observe-only') return result;

  const raw = String(rawContent || '');
  const codeOnly = typeof stripComments === 'function' ? stripComments(raw) : raw;
  if (!specMutatesDomainState(codeOnly)) return result;

  const hasRevertOrTeardown = REVERT_OR_TEARDOWN_RE.test(codeOnly);
  const policyExemption = findMatchingExemption(policy, specRel);
  if (policyExemption) {
    if (policyExemption.requiresRevert !== false && !hasRevertOrTeardown) {
      result.violations.push(
        `[Safety Policy Bridge] ${specRel} is listed in ${SAFETY_POLICY_REL} \`specExemptions\` but has no \`try/finally\` revert or \`teardown\` cleanup.`
      );
    }
    return result;
  }

  const inlineMatch = raw.match(SAFETY_EXCEPTION_RE);
  if (inlineMatch) {
    const reason = inlineMatch[1].trim();
    if (reason.length < 5) {
      result.violations.push(
        `[Safety Policy Bridge] ${specRel} has \`@safety-exception:\` with an empty or too-short reason (>= 5 chars required).`
      );
      return result;
    }
    if (!hasRevertOrTeardown) {
      result.violations.push(
        `[Safety Policy Bridge] ${specRel} declares \`@safety-exception: ${reason}\` under \`observe-only\` mode, but has no \`try/finally\` revert or \`teardown\` cleanup.`
      );
    }
    return result;
  }

  const protectedHit = findReferencedProtectedRecord(policy, codeOnly);
  const msg = `[Safety Policy Bridge] ${specRel} mutates state${protectedHit ? ` referencing protected record '${protectedHit}'` : ''} while ${SAFETY_POLICY_REL} is in 'observe-only' mode. Add \`// @safety-exception: <reason>\` with a \`try/finally\` revert/teardown, register it in \`specExemptions\`, or switch safety mode to 'sandbox-mutate'.`;

  if (protectedHit || policy.enforceInAudit === true) {
    result.violations.push(msg);
  } else {
    result.warnings.push(msg);
  }
  return result;
}
