/**
 * Evolution Ledger Store (`scripts/lib/evolve/evolve-store.mjs`).
 *
 * Persists `.agents/domain/evolve-ledger.json` tracking:
 * - Tier-1 auto-applied & pending rules (provenance, hit-counter, TTL, rollback snapshot)
 * - Tier-2 air-gapped upstream proposals (`.agents/improvements/<id>.md`)
 * - Last known verify/heal health baseline for automatic regression rollback
 * - Upgrade reconciliation (retiring local overrides/proposals incorporated by `cortex upgrade`)
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  assertNoSecretsInObject,
  assertSafeWritePath,
  readSafeWorkspaceJson,
  writeSafeWorkspaceFile,
} from '../domain-learning/secret-guard.mjs';

export const EVOLVE_LEDGER_REL = '.agents/domain/evolve-ledger.json';
export const DEFAULT_TTL_DAYS = 30;

export function createEmptyLedger() {
  return {
    schemaVersion: '1.0.0',
    updatedAt: new Date().toISOString(),
    lastHealth: null,
    rules: [],
    proposals: [],
  };
}

export function loadEvolveLedger(rootDir = process.cwd()) {
  const res = readSafeWorkspaceJson(rootDir, EVOLVE_LEDGER_REL);
  if (!res.exists) {
    return { exists: false, ledger: createEmptyLedger(), path: EVOLVE_LEDGER_REL };
  }
  if (res.parseError || !res.data || typeof res.data !== 'object') {
    return {
      exists: true,
      parseError: res.parseError || 'Invalid evolve-ledger.json structure',
      ledger: createEmptyLedger(),
      path: EVOLVE_LEDGER_REL,
    };
  }
  const data = res.data;
  return {
    exists: true,
    path: EVOLVE_LEDGER_REL,
    ledger: {
      schemaVersion: String(data.schemaVersion || '1.0.0'),
      updatedAt: String(data.updatedAt || new Date().toISOString()),
      lastHealth: data.lastHealth && typeof data.lastHealth === 'object' ? data.lastHealth : null,
      rules: Array.isArray(data.rules) ? data.rules : [],
      proposals: Array.isArray(data.proposals) ? data.proposals : [],
    },
  };
}

export function saveEvolveLedger(rootDir = process.cwd(), ledger, { dryRun = false } = {}) {
  const next = {
    schemaVersion: '1.0.0',
    updatedAt: new Date().toISOString(),
    lastHealth: ledger?.lastHealth || null,
    rules: Array.isArray(ledger?.rules) ? ledger.rules : [],
    proposals: Array.isArray(ledger?.proposals) ? ledger.proposals : [],
  };
  assertNoSecretsInObject(next, 'evolve-ledger');
  const serialized = JSON.stringify(next, null, 2) + '\n';
  if (!dryRun) {
    writeSafeWorkspaceFile(rootDir, EVOLVE_LEDGER_REL, serialized, EVOLVE_LEDGER_REL);
  }
  return { ok: true, path: EVOLVE_LEDGER_REL, ledger: next, written: !dryRun };
}

export function upsertRuleRecord(ledger, record) {
  const idx = ledger.rules.findIndex((r) => r.id === record.id || (r.signature && r.signature === record.signature));
  if (idx >= 0) {
    ledger.rules[idx] = { ...ledger.rules[idx], ...record };
    return ledger.rules[idx];
  }
  ledger.rules.push(record);
  return record;
}

export function upsertProposalRecord(ledger, record) {
  const idx = ledger.proposals.findIndex((p) => p.id === record.id || (p.signature && p.signature === record.signature));
  if (idx >= 0) {
    ledger.proposals[idx] = { ...ledger.proposals[idx], ...record };
    return ledger.proposals[idx];
  }
  ledger.proposals.push(record);
  return record;
}

/**
 * Increments hit-count and refreshes `lastVerified` for applied rules matching active scopes/routes/skills.
 */
export function recordRuleHit(
  rootDir = process.cwd(),
  { ruleId = '', signature = '', route = '', skill = '', targetPaths = [], forceWrite = false } = {}
) {
  const loaded = loadEvolveLedger(rootDir);
  if (!loaded.exists || loaded.parseError) return { updated: 0, written: false };
  const today = new Date().toISOString().slice(0, 10);
  const targetSet = new Set(
    (Array.isArray(targetPaths) ? targetPaths : []).map((p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, ''))
  );
  let updated = 0;

  for (const r of loaded.ledger.rules) {
    if (r.status !== 'applied') continue;
    const matchId = ruleId && r.id === ruleId;
    const matchSig = signature && r.signature === signature;
    const scopes = Array.isArray(r.scopes) ? r.scopes : [];
    const matchRoute = route && scopes.includes(`route:${route.toLowerCase()}`);
    const matchSkill = skill && scopes.includes(`skill:${skill.toLowerCase()}`);
    const matchPath = r.targetPath && targetSet.has(String(r.targetPath).replace(/\\/g, '/').replace(/^\.\//, ''));
    if (matchId || matchSig || matchRoute || matchSkill || matchPath) {
      const prevHits = Number(r.hitCount) || 0;
      if (!forceWrite && prevHits > 0 && r.lastVerified === today) continue;
      r.hitCount = prevHits + 1;
      r.lastVerified = today;
      updated += 1;
    }
  }
  if (updated > 0) saveEvolveLedger(rootDir, loaded.ledger);
  return { updated, written: updated > 0 };
}

/**
 * Restores a Tier-1 override file from the rule's rollback snapshot (or removes the rule bullet).
 */
export function rollbackRuleById(rootDir = process.cwd(), idOrPrefix, { reason = 'manual-rollback', dryRun = false } = {}) {
  const loaded = loadEvolveLedger(rootDir);
  const ledger = loaded.ledger;
  const target = ledger.rules.find(
    (r) => r.id === idOrPrefix || (idOrPrefix && r.id.startsWith(idOrPrefix))
  );
  if (!target) {
    return { ok: false, error: `Rule '${idOrPrefix}' not found in ${EVOLVE_LEDGER_REL}.` };
  }
  if (target.status === 'rolled-back') {
    return { ok: true, alreadyRolledBack: true, rule: target };
  }

  let fileAction = 'none';
  if (target.targetPath && target.targetPath.startsWith('.agents/overrides/')) {
    const absPath = assertSafeWritePath(rootDir, path.join(rootDir, target.targetPath), target.targetPath);
    if (target.rollbackSnapshot && target.rollbackSnapshot.existed === false) {
      fileAction = 'delete-file';
      if (!dryRun && fs.existsSync(absPath)) fs.unlinkSync(absPath);
    } else if (typeof target.rollbackSnapshot?.previousContent === 'string') {
      fileAction = 'restore-snapshot';
      if (!dryRun) {
        writeSafeWorkspaceFile(rootDir, target.targetPath, target.rollbackSnapshot.previousContent, target.targetPath);
      }
    } else if (fs.existsSync(absPath) && target.ruleText) {
      const existing = fs.readFileSync(absPath, 'utf8');
      const bullet = `- ${target.ruleText}`.toLowerCase();
      const keptLines = existing
        .split(/\r?\n/)
        .filter((line) => line.trim().toLowerCase() !== bullet);
      const hasRemainingBullets = keptLines.some((line) => /^\s*[-*]\s+\S/.test(line));
      const isEvolveOwned = /^\*\*Owner:\*\*\s*cortex-evolve\b/im.test(existing) || !/^\*\*Owner:\*\*/im.test(existing);
      if (!hasRemainingBullets && isEvolveOwned) {
        // Framework-owned override files with zero remaining rules are removed cleanly (hand-authored Owner files are preserved).
        fileAction = 'delete-file';
        if (!dryRun && fs.existsSync(absPath)) fs.unlinkSync(absPath);
      } else {
        const filtered = keptLines.join('\n');
        fileAction = 'strip-bullet';
        if (!dryRun) {
          writeSafeWorkspaceFile(rootDir, target.targetPath, filtered.endsWith('\n') ? filtered : `${filtered}\n`, target.targetPath);
        }
      }
    }
  }

  target.status = 'rolled-back';
  target.rolledBackAt = new Date().toISOString();
  target.rollbackReason = String(reason || 'manual-rollback').slice(0, 160);
  saveEvolveLedger(rootDir, ledger, { dryRun });

  return { ok: true, rule: target, fileAction, written: !dryRun };
}

/**
 * Finds and optionally prunes zero-hit rules older than their TTL (default 30 days).
 */
export function pruneStaleRules(
  rootDir = process.cwd(),
  { nowMs = Date.now(), maxAgeDays = DEFAULT_TTL_DAYS, apply = false, dryRun = false } = {}
) {
  const loaded = loadEvolveLedger(rootDir);
  const ledger = loaded.ledger;
  const stale = [];

  for (const r of ledger.rules) {
    if (r.status !== 'applied') continue;
    const ttl = Number(r.ttlDays) > 0 ? Number(r.ttlDays) : maxAgeDays;
    const refTs = Date.parse(r.lastVerified || r.appliedAt || '');
    if (!Number.isFinite(refTs)) continue;
    const ageDays = Math.floor((nowMs - refTs) / (24 * 60 * 60 * 1000));
    const hits = Number(r.hitCount) || 0;
    if (hits === 0 && ageDays >= ttl) {
      stale.push({ id: r.id, targetPath: r.targetPath, ageDays, ttlDays: ttl, hitCount: hits, ruleText: r.ruleText });
    }
  }

  const prunedIds = [];
  if (apply && !dryRun) {
    for (const item of stale) {
      const rb = rollbackRuleById(rootDir, item.id, { reason: `pruned-stale-${item.ageDays}d`, dryRun: false });
      if (rb.ok) {
        const refreshed = loadEvolveLedger(rootDir).ledger;
        const rec = refreshed.rules.find((x) => x.id === item.id);
        if (rec) {
          rec.status = 'pruned';
          rec.prunedAt = new Date().toISOString();
          saveEvolveLedger(rootDir, refreshed, { dryRun: false });
        }
        prunedIds.push(item.id);
      }
    }
  }

  return { ok: true, staleCount: stale.length, stale, prunedIds, applied: Boolean(apply && !dryRun) };
}

/**
 * Reconciles local overrides and queued Tier-2 proposals after `cortex upgrade`.
 * Retires proposals whose signature/target was adopted upstream (or matches upgraded version notes).
 */
export function reconcileAfterUpgrade(
  rootDir = process.cwd(),
  { newVersion = '', upgradedFiles = [], dryRun = false } = {}
) {
  const loaded = loadEvolveLedger(rootDir);
  if (!loaded.exists || loaded.parseError) {
    return { ok: true, retiredProposals: [], retiredRules: [], skipped: true };
  }
  const ledger = loaded.ledger;
  const normUpgraded = new Set((upgradedFiles || []).map((f) => String(f).replace(/\\/g, '/').replace(/^\.\//, '')));
  const retiredProposals = [];
  const retiredRules = [];
  const now = new Date().toISOString();

  for (const p of ledger.proposals) {
    if (p.status === 'retired') continue;
    const targetNorm = String(p.targetPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (targetNorm && normUpgraded.has(targetNorm)) {
      p.status = 'retired';
      p.retiredAt = now;
      p.retiredByVersion = newVersion || 'upgrade';
      retiredProposals.push(p.id);
    }
  }

  for (const r of ledger.rules) {
    if (r.status !== 'applied') continue;
    const linkedTarget = String(r.upstreamTargetPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (linkedTarget && normUpgraded.has(linkedTarget)) {
      if (!dryRun) {
        rollbackRuleById(rootDir, r.id, { reason: `retired-by-upgrade:${newVersion || 'latest'}`, dryRun: false });
      }
      r.status = 'retired';
      r.retiredAt = now;
      r.retiredByVersion = newVersion || 'upgrade';
      retiredRules.push(r.id);
    }
  }

  if (retiredProposals.length > 0 || retiredRules.length > 0) {
    saveEvolveLedger(rootDir, ledger, { dryRun });
  }

  return { ok: true, newVersion: newVersion || null, retiredProposals, retiredRules, written: !dryRun };
}
