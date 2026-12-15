/**
 * Reviewed suppression & allowlist engine for `scripts/audit-solid.mjs`.
 *
 * Supports two auditable affordances:
 *   1. Inline comments in audited source/spec files:
 *        // audit-solid-ignore [Rule Name]: <reason>
 *        /* audit-solid-ignore [Rule Name]: <reason> *\/
 *   2. Repo-level `.audit-solid.json`:
 *        {
 *          "allowLiterals": ["Admin"],
 *          "suppressions": [
 *            { "rule": "LSP Contract", "file": "src/components/dropdown.component.ts", "reason": "..." }
 *          ]
 *        }
 *
 * Guardrails:
 *   - Every suppression MUST include a non-empty justification reason (>= 5 chars).
 *   - Critical security and CI safety gates are non-suppressible.
 */
import fs from 'node:fs';
import path from 'node:path';

export const AUDIT_CONFIG_FILENAME = '.audit-solid.json';
const MIN_REASON_LENGTH = 5;

export const NON_SUPPRESSIBLE_RULES = new Set([
  'enterprise code security gate',
  'secret hygiene gate',
  'ci focus ban',
  'zero-assertion test',
  'unawaited assertion',
  'swallowed assertion',
  'invalid suppression',
  'audit config error',
  'script size ratchet',
  'script size budget',
]);

function normRule(rule) {
  return String(rule || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
}

function normRelPath(p) {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

/**
 * Loads optional `.audit-solid.json` from `rootDir`.
 * Returns `{ allowLiterals: Set<string>, suppressions: Array, violations: string[], warnings: string[] }`.
 */
export function loadAuditConfig(rootDir) {
  const allowLiterals = new Set();
  const allowedCssPrefixes = [];
  const allowedBusinessTerms = [];
  const suppressions = [];
  const violations = [];
  const warnings = [];
  const configPath = path.join(rootDir, AUDIT_CONFIG_FILENAME);

  let maxActionTimeoutMs = 15_000;
  if (!fs.existsSync(configPath)) {
    return { allowLiterals, allowedCssPrefixes, allowedBusinessTerms, maxActionTimeoutMs, suppressions, violations, warnings };
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    violations.push(
      `[Audit Config Error] Failed to parse ${AUDIT_CONFIG_FILENAME}: ${err.message}`
    );
    return { allowLiterals, allowedCssPrefixes, allowedBusinessTerms, maxActionTimeoutMs, suppressions, violations, warnings };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    violations.push(`[Audit Config Error] ${AUDIT_CONFIG_FILENAME} must contain a JSON object.`);
    return { allowLiterals, allowedCssPrefixes, allowedBusinessTerms, maxActionTimeoutMs, suppressions, violations, warnings };
  }

  if (parsed.allowLiterals !== undefined) {
    if (!Array.isArray(parsed.allowLiterals)) {
      violations.push(
        `[Audit Config Error] ${AUDIT_CONFIG_FILENAME} 'allowLiterals' must be an array of strings.`
      );
    } else {
      for (const lit of parsed.allowLiterals) {
        if (typeof lit === 'string' && lit.trim().length > 0) {
          allowLiterals.add(lit.trim());
        }
      }
    }
  }

  if (parsed.allowedCssPrefixes !== undefined) {
    if (!Array.isArray(parsed.allowedCssPrefixes)) {
      violations.push(
        `[Audit Config Error] ${AUDIT_CONFIG_FILENAME} 'allowedCssPrefixes' must be an array of CSS class prefix strings (e.g. [".oxd-"]).`
      );
    } else {
      for (const raw of parsed.allowedCssPrefixes) {
        if (typeof raw === 'string' && raw.trim().length > 0) {
          const clean = raw.trim();
          allowedCssPrefixes.push(clean.startsWith('.') ? clean : `.${clean}`);
        }
      }
    }
  }

  if (parsed.allowedBusinessTerms !== undefined) {
    if (!Array.isArray(parsed.allowedBusinessTerms)) {
      violations.push(
        `[Audit Config Error] ${AUDIT_CONFIG_FILENAME} 'allowedBusinessTerms' must be an array of strings (e.g. ["Shadow DOM"]).`
      );
    } else {
      for (const raw of parsed.allowedBusinessTerms) {
        if (typeof raw === 'string' && raw.trim().length > 0) {
          allowedBusinessTerms.push(raw.trim());
        }
      }
    }
  }

  if (parsed.maxActionTimeoutMs !== undefined) {
    if (typeof parsed.maxActionTimeoutMs !== 'number' || !Number.isFinite(parsed.maxActionTimeoutMs) || parsed.maxActionTimeoutMs <= 0) {
      violations.push(
        `[Audit Config Error] ${AUDIT_CONFIG_FILENAME} 'maxActionTimeoutMs' must be a positive number (e.g. 15000).`
      );
    } else {
      maxActionTimeoutMs = Math.floor(parsed.maxActionTimeoutMs);
    }
  }

  if (parsed.suppressions !== undefined) {
    if (!Array.isArray(parsed.suppressions)) {
      violations.push(
        `[Audit Config Error] ${AUDIT_CONFIG_FILENAME} 'suppressions' must be an array of { rule, file, reason } entries.`
      );
    } else {
      for (let i = 0; i < parsed.suppressions.length; i++) {
        const entry = parsed.suppressions[i];
        const rule = normRule(entry?.rule);
        const file = normRelPath(entry?.file);
        const reason = String(entry?.reason || '').trim();

        if (!rule || !file) {
          violations.push(
            `[Audit Config Error] ${AUDIT_CONFIG_FILENAME} suppressions[${i}] must specify both 'rule' and 'file'.`
          );
          continue;
        }
        if (file === '*' || file === '**') {
          violations.push(
            `[Audit Config Error] ${AUDIT_CONFIG_FILENAME} suppressions[${i}] cannot use wildcard '${file}'. Scope suppressions to a specific file or directory prefix (ending in '/').`
          );
          continue;
        }
        if (reason.length < MIN_REASON_LENGTH) {
          violations.push(
            `[Invalid Suppression] ${AUDIT_CONFIG_FILENAME} suppressions[${i}] (${entry.rule} on ${file}) requires a justification 'reason' (>= ${MIN_REASON_LENGTH} chars).`
          );
          continue;
        }
        if (NON_SUPPRESSIBLE_RULES.has(rule)) {
          warnings.push(
            `[Non-Suppressible Gate] ${AUDIT_CONFIG_FILENAME} cannot suppress critical rule '${entry.rule}'. Directive ignored.`
          );
          continue;
        }
        suppressions.push({ rule, file, reason, source: AUDIT_CONFIG_FILENAME });
      }
    }
  }

  return { allowLiterals, allowedCssPrefixes, allowedBusinessTerms, maxActionTimeoutMs, suppressions, violations, warnings };
}

/**
 * Scans audited files for inline `audit-solid-ignore` directives:
 *   // audit-solid-ignore [Rule Name]: <reason>
 *   /* audit-solid-ignore [Rule Name]: <reason> *\/
 */
export function collectInlineSuppressions(rootDir, files) {
  const suppressions = [];
  const violations = [];
  const warnings = [];
  const directiveRe =
    /(?:\/\/|\/\*)[ \t]*audit-solid-ignore[ \t]+(?:\[([^\]]+)\]|([^:\r\n*]+?))(?:[ \t]*:[ \t]*([^\r\n*]*))?(?:\*\/)?/gi;

  for (const absFile of files) {
    if (!fs.existsSync(absFile)) continue;
    let content;
    try {
      content = fs.readFileSync(absFile, 'utf8');
    } catch {
      continue;
    }
    if (!content.includes('audit-solid-ignore')) continue;

    const relFile = path.relative(rootDir, absFile).replace(/\\/g, '/');
    for (const m of content.matchAll(directiveRe)) {
      const rawRule = (m[1] || m[2] || '').trim();
      const rule = normRule(rawRule);
      const reason = (m[3] || '').trim();

      if (!rule) {
        violations.push(
          `[Invalid Suppression] ${relFile} has an audit-solid-ignore directive missing a rule name. Format: // audit-solid-ignore [<Rule Name>]: <reason>`
        );
        continue;
      }
      if (reason.length < MIN_REASON_LENGTH) {
        violations.push(
          `[Invalid Suppression] ${relFile} has an audit-solid-ignore directive for [${rawRule}] without a justification reason (>= ${MIN_REASON_LENGTH} chars). Format: // audit-solid-ignore [${rawRule}]: <reason>`
        );
        continue;
      }
      if (NON_SUPPRESSIBLE_RULES.has(rule)) {
        warnings.push(
          `[Non-Suppressible Gate] ${relFile} cannot suppress critical rule [${rawRule}]. Directive ignored.`
        );
        continue;
      }
      suppressions.push({ rule, file: relFile, reason, source: relFile });
    }
  }

  return { suppressions, violations, warnings };
}

function matchesFileTarget(messageBody, targetFile) {
  if (targetFile.endsWith('/')) {
    return messageBody.includes(targetFile);
  }
  const idx = messageBody.indexOf(targetFile);
  if (idx === -1) return false;
  const after = messageBody[idx + targetFile.length];
  return after === undefined || /[\s:;,)'"]/.test(after);
}

/**
 * Filters `violations` against collected inline & config suppressions.
 * Returns `{ remaining: string[], suppressed: Array, unused: Array }`.
 */
export function applySuppressions(violations, allSuppressions) {
  if (!allSuppressions || allSuppressions.length === 0) {
    return { remaining: violations, suppressed: [], unused: [] };
  }

  const remaining = [];
  const suppressed = [];
  const usedIndices = new Set();

  for (const v of violations) {
    const parsed = v.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (!parsed) {
      remaining.push(v);
      continue;
    }
    const vRule = normRule(parsed[1]);
    const vBody = parsed[2];

    if (NON_SUPPRESSIBLE_RULES.has(vRule)) {
      remaining.push(v);
      continue;
    }

    const matchIdx = allSuppressions.findIndex(
      (s) => s.rule === vRule && matchesFileTarget(vBody, s.file)
    );
    if (matchIdx !== -1) {
      usedIndices.add(matchIdx);
      const match = allSuppressions[matchIdx];
      suppressed.push({
        violation: v,
        rule: parsed[1],
        file: match.file,
        reason: match.reason,
        source: match.source,
      });
    } else {
      remaining.push(v);
    }
  }

  const unused = allSuppressions.filter((_, idx) => !usedIndices.has(idx));
  return { remaining, suppressed, unused };
}

/**
 * High-level helper invoked at the end of `audit-solid.mjs`.
 * Merges `.audit-solid.json` config diagnostics + inline `audit-solid-ignore` directives,
 * applies suppressions, warns on stale/unmatched suppressions, and returns `{ violations, warnings, suppressed }`.
 */
export function runAuditSuppressions(rootDir, auditConfig, auditedFiles, violations, warnings) {
  const inline = collectInlineSuppressions(rootDir, auditedFiles);
  const allWarnings = [...warnings, ...auditConfig.warnings, ...inline.warnings];
  const allViolations = [...violations, ...auditConfig.violations, ...inline.violations];
  const allSuppressions = [...auditConfig.suppressions, ...inline.suppressions];

  const violRes = applySuppressions(allViolations, allSuppressions);
  const warnRes = applySuppressions(allWarnings, allSuppressions);

  const unusedViolSet = new Set(violRes.unused);
  const trulyUnused = warnRes.unused.filter((s) => unusedViolSet.has(s));

  const finalWarnings = [...warnRes.remaining];
  for (const s of trulyUnused) {
    finalWarnings.push(
      `[Stale Suppression Warning] ${s.source} suppresses [${s.rule}] on '${s.file}', which did not match any finding. Remove stale suppressions.`
    );
  }
  return {
    violations: violRes.remaining,
    warnings: finalWarnings,
    suppressed: [...violRes.suppressed, ...warnRes.suppressed],
  };
}
