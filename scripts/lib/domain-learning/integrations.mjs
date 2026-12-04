/**
 * Modular Domain-Learning Integration Hooks for `audit-solid`, `orchestrate`, and `context-pack`.
 * Preserves legacy baselined script line budgets and backward compatibility on repos without
 * `.agents/domain/hypotheses.json` or `.agents/domain/safety-policy.json`.
 */
import { buildInterviewQueue, loadHypotheses, validateHypothesesDoc } from './hypotheses-store.mjs';
import { loadSafetyPolicy, resolveEffectiveSafetyMode, validateSafetyPolicy } from './safety-policy.mjs';

/** Progressive Strictness audit hook invoked from `auditOntologyGate`. */
export function auditDomainLearningGate(rootDir, { violations, warnings }) {
  const parts = [];
  const hypRes = loadHypotheses(rootDir);
  if (hypRes.exists) {
    if (hypRes.parseError) {
      violations.push(`[Domain Learning Gate] ${hypRes.parseError}`);
    } else {
      const check = validateHypothesesDoc(hypRes.doc);
      for (const err of check.errors) violations.push(`[Domain Learning Gate] ${err}`);
      if (check.valid) {
        const list = hypRes.doc.hypotheses || [];
        const openCount = list.filter((h) => h.status === 'open').length;
        const disputedCount = list.filter((h) => h.status === 'disputed').length;
        const openP0 = list.filter((h) => (h.status === 'open' || h.status === 'disputed') && h.priority === 'p0').length;
        if (disputedCount > 0) {
          warnings.push(
            `[Domain Hypotheses Disputed] ${disputedCount} disputed hypothesis(es) conflict with observed app behavior. Run 'npx cortex learn hypotheses interview' to resolve.`
          );
        }
        if (openP0 > 0) {
          warnings.push(
            `[Domain Hypotheses P0] ${openP0} P0 hypothesis(es) await engineer confirmation via 'npx cortex learn hypotheses interview'.`
          );
        }
        parts.push(`hypotheses: ${openCount} open (${disputedCount} disputed)`);
      }
    }
  }

  const safetyRes = loadSafetyPolicy(rootDir);
  if (safetyRes.exists) {
    if (safetyRes.parseError) {
      violations.push(`[Exploration Safety Gate] ${safetyRes.parseError}`);
    } else {
      const check = validateSafetyPolicy(safetyRes.policy);
      for (const err of check.errors) violations.push(`[Exploration Safety Gate] ${err}`);
      for (const w of check.warnings) warnings.push(`[Exploration Safety Advisory] ${w}`);
      if (check.valid) {
        parts.push(`safety: ${safetyRes.policy.mode}`);
      }
    }
  }

  return parts.length > 0 ? `, ${parts.join(', ')}` : '';
}

/** Surfaces unresolved/disputed domain hypotheses inside `orchestrate` GATE_OPTIONS. */
export function appendLearningGateOptions(rootDir, stageOptions, whyParts) {
  if (!rootDir) return false;
  const hypRes = loadHypotheses(rootDir);
  if (!hypRes.exists || hypRes.parseError || !hypRes.doc) return false;
  const queue = buildInterviewQueue(rootDir, { limit: 3 });
  const activeCount = queue.totalOpen + queue.totalDisputed;
  if (activeCount === 0 || queue.items.length === 0) return false;

  const top = queue.items[0];
  stageOptions.unshift({
    id: 'domain-hypotheses-interview',
    label: `(Recommended) Resolve ${activeCount} open/disputed domain hypothesis(es) with engineer (top: ${top.id})`,
    command: 'npx cortex learn hypotheses interview',
  });
  whyParts.push(
    `Domain learning queue has ${queue.totalOpen} open and ${queue.totalDisputed} disputed hypothesis(es) awaiting engineer confirmation.`
  );
  return true;
}

/** Emits ultra-compact learning/safety context lines when configured (zero overhead otherwise). */
export function formatContextLearningLines(rootDir, { route = '', entity = '' } = {}) {
  const lines = [];
  const safetyRes = loadSafetyPolicy(rootDir);
  if (safetyRes.exists && safetyRes.policy) {
    const mode = resolveEffectiveSafetyMode(safetyRes.policy, { route: route || '/' });
    const prefix = safetyRes.policy.syntheticDataPrefix || 'none';
    const protCount = Array.isArray(safetyRes.policy.protectedRecords) ? safetyRes.policy.protectedRecords.length : 0;
    lines.push(`SAFETY | mode=${mode} | prefix=${prefix} | protected=${protCount}`);
  }
  const hypRes = loadHypotheses(rootDir);
  if (hypRes.exists && hypRes.doc) {
    const queue = buildInterviewQueue(rootDir, { limit: 1, entity, route });
    const top = queue.items[0];
    if (queue.totalOpen > 0 || queue.totalDisputed > 0) {
      lines.push(
        `HYPOTH | open=${queue.totalOpen} disputed=${queue.totalDisputed}${top ? ` | top=${top.id} (${top.priority})` : ''}`
      );
    }
  }
  return lines;
}
