/**
 * Lightweight Dark Factory status bridge for `orchestrate.mjs`.
 * Surfaces configured goals and promotable `@shadow` specs without bloating `orchestrate.mjs`.
 */
import { loadGoals } from './goals.mjs';
import { loadSoakLedger } from './shadow-promote.mjs';

export function summarizeDarkFactoryStatus(rootDir = process.cwd()) {
  let goalCount = 0;
  let goalsConfigured = false;
  try {
    const loaded = loadGoals(rootDir);
    if (loaded.exists && Array.isArray(loaded.data?.goals)) {
      goalsConfigured = true;
      goalCount = loaded.data.goals.length;
    }
  } catch {
    // ignore malformed goals.json during passive diagnostics
  }

  let readyShadowSpecs = [];
  let shadowSpecs = 0;
  let quarantinedShadowSpecs = 0;
  try {
    const ledger = loadSoakLedger(rootDir);
    for (const [specPath, entry] of Object.entries(ledger.specs || {})) {
      if (entry?.status === 'ready_to_promote') readyShadowSpecs.push(specPath);
      else if (entry?.status === 'shadow') shadowSpecs += 1;
      else if (entry?.status === 'quarantined') quarantinedShadowSpecs += 1;
    }
  } catch {
    // ignore unreadable soak ledger
  }

  const active = goalsConfigured || readyShadowSpecs.length > 0 || shadowSpecs > 0 || quarantinedShadowSpecs > 0;
  let hint = '';
  if (readyShadowSpecs.length > 0) {
    hint = `npx cortex promote --apply (${readyShadowSpecs.length} @shadow ready)`;
  } else if (goalsConfigured && goalCount > 0) {
    hint = `npx cortex goal plan --compact | npx cortex goal run --all`;
  }

  return {
    active,
    goalsConfigured,
    goalCount,
    shadowSpecs,
    readyShadowCount: readyShadowSpecs.length,
    readyShadowSpecs,
    quarantinedShadowSpecs,
    hint,
  };
}
