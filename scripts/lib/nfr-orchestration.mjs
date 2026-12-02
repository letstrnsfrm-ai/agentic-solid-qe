/**
 * Non-Functional Requirement (NFR) Orchestration, Charter Normalization & Autonomous Focus Helpers.
 * Pure Node.js ESM, zero external dependencies.
 */

export const NFR_CHARTERS = [
  'accessibility',
  'visual-regression',
  'performance-budget',
  'security-hygiene',
  'chaos-network-500',
];

export const NFR_CHARTER_ALIASES = ['performance', 'security', 'visual', 'layout', 'resilience'];

export const STAGE2_EXPANSION_CHARTERS = [
  'multi-persona-auth',
  'boundary-analysis',
  'state-interruption',
  ...NFR_CHARTERS,
  ...NFR_CHARTER_ALIASES,
];

const NFR_CHARTER_SET = new Set([...NFR_CHARTERS, ...NFR_CHARTER_ALIASES]);
const STAGE2_EXPANSION_SET = new Set(STAGE2_EXPANSION_CHARTERS);

export const NFR_DIMENSION_DEFS = [
  {
    key: 'a11y',
    label: 'Accessibility',
    countField: 'a11ySpecs',
    charter: 'accessibility',
    tag: '@a11y',
    slugSuffix: 'a11y',
    optionId: 'nfr-expand-a11y',
    labelPrefix: '@p2 Accessibility (WCAG/axe)',
    textPattern: /\b(?:a11y|accessibility)\b|toPassAxeAudit/i,
  },
  {
    key: 'perf',
    label: 'Performance',
    countField: 'perfSpecs',
    charter: 'performance-budget',
    tag: '@perf',
    slugSuffix: 'perf',
    optionId: 'nfr-expand-perf',
    labelPrefix: '@p2 Performance Budget (Web Vitals/SLA)',
    textPattern: /\b(?:perf|performance|performance-budget)\b|toMeetPerformanceBudget/i,
  },
  {
    key: 'security',
    label: 'Security Hygiene',
    countField: 'securitySpecs',
    charter: 'security-hygiene',
    tag: '@security',
    slugSuffix: 'security',
    optionId: 'nfr-expand-security',
    labelPrefix: '@p2 Security Hygiene (Headers/CSP/Storage)',
    textPattern: /\b(?:security|security-hygiene)\b|toMeetSecurityHygiene/i,
  },
  {
    key: 'visual',
    label: 'Visual Regression',
    countField: 'visualSpecs',
    charter: 'visual-regression',
    tag: '@visual',
    slugSuffix: 'visual',
    optionId: 'nfr-expand-visual',
    labelPrefix: '@p2 Visual Regression Snapshot',
    textPattern: /\b(?:visual|visual-regression)\b|toHaveScreenshot/i,
  },
  {
    key: 'layout',
    label: 'Layout Health',
    countField: 'layoutSpecs',
    charter: 'visual-regression',
    tag: '@layout',
    slugSuffix: 'layout',
    optionId: 'nfr-expand-layout',
    labelPrefix: '@p2 Responsive Layout & Overflow Check',
    textPattern: /\b(?:layout|responsive|overflow)\b|layoutCollector/i,
  },
  {
    key: 'resilience',
    label: 'Resilience & Chaos',
    countField: 'resilienceSpecs',
    charter: 'chaos-network-500',
    tag: '@resilience',
    slugSuffix: 'resilience',
    optionId: 'nfr-expand-resilience',
    labelPrefix: '@p2 Network Resilience & Fault Injection',
    textPattern: /\b(?:resilience|chaos|chaos-network-500|offline)\b/i,
  },
];

const NFR_OPTION_PATTERN =
  /\b(?:nfr|a11y|accessibility|perf|performance|performance-budget|security|security-hygiene|visual|visual-regression|layout|resilience|chaos|chaos-network-500)\b/i;

export function isNfrCharter(charter) {
  return NFR_CHARTER_SET.has(String(charter || '').trim().toLowerCase());
}

export function isStage2ExpansionCharter(charter) {
  return STAGE2_EXPANSION_SET.has(String(charter || '').trim().toLowerCase());
}

/**
 * Compute NFR spec/tape coverage and missing dimensions.
 * Preserves legacy 6 keys (`a11ySpecs`, `perfSpecs`, `securitySpecs`, `visualSpecs`,
 * `totalNfrSpecs`, `nfrTapes`) and adds `layoutSpecs`, `resilienceSpecs`, `missingDimensions`.
 */
export function computeNfrCoverage(rawSpecs = [], tapes = []) {
  const safeSpecs = Array.isArray(rawSpecs) ? rawSpecs : [];
  const safeTapes = Array.isArray(tapes) ? tapes : [];
  const countNfr = (re) =>
    safeSpecs.filter((s) => re.test(String(s?.rawContent || ''))).length;

  const a11ySpecs = countNfr(/@a11y\b|toPassAxeAudit|a11yCollector|toMatchAriaSnapshot/);
  const perfSpecs = countNfr(/@perf\b|toMeetPerformanceBudget|perfCollector/);
  const securitySpecs = countNfr(/@security\b|toMeetSecurityHygiene|securityCollector/);
  const visualSpecs = countNfr(/@visual\b|toHaveScreenshot/);
  const layoutSpecs = countNfr(
    /@layout\b|layoutCollector|checkLayout|hasHorizontalOverflow|toHaveNoHorizontalOverflow|toHaveNoBrokenImages/
  );
  const resilienceSpecs = countNfr(
    /@resilience\b|@chaos\b|chaos-network-500|setOffline\s*\(|route\.abort\s*\(/
  );
  const totalNfrSpecs = countNfr(
    /@(?:nfr|a11y|perf|security|visual|layout|resilience|chaos)\b|a11yCollector|perfCollector|securityCollector|layoutCollector|toHaveScreenshot|toMatchAriaSnapshot|toPassAxeAudit|toMeetPerformanceBudget|toMeetSecurityHygiene/
  );
  const nfrTapes = safeTapes.filter((t) => isNfrCharter(t?.charter)).length;

  const countsByKey = {
    a11y: a11ySpecs,
    perf: perfSpecs,
    security: securitySpecs,
    visual: visualSpecs,
    layout: layoutSpecs,
    resilience: resilienceSpecs,
  };
  const missingDimensions = NFR_DIMENSION_DEFS.filter(
    (d) => (countsByKey[d.key] || 0) === 0
  ).map((d) => d.key);

  return {
    a11ySpecs,
    perfSpecs,
    securitySpecs,
    visualSpecs,
    layoutSpecs,
    resilienceSpecs,
    totalNfrSpecs,
    nfrTapes,
    missingDimensions,
  };
}

/**
 * Normalize NFR coverage into orchestrate.mjs `healthSnapshot` fields.
 */
export function buildNfrHealthSnapshot(coverage) {
  const raw = coverage?.nfrCoverage && typeof coverage.nfrCoverage === 'object' ? coverage.nfrCoverage : {};
  const a11ySpecs = Number(raw.a11ySpecs) || 0;
  const perfSpecs = Number(raw.perfSpecs) || 0;
  const securitySpecs = Number(raw.securitySpecs) || 0;
  const visualSpecs = Number(raw.visualSpecs) || 0;
  const layoutSpecs = Number(raw.layoutSpecs) || 0;
  const resilienceSpecs = Number(raw.resilienceSpecs) || 0;
  const totalNfrSpecs = Number(raw.totalNfrSpecs) || 0;
  const nfrTapes = Number(raw.nfrTapes) || 0;

  const countsByKey = {
    a11y: a11ySpecs,
    perf: perfSpecs,
    security: securitySpecs,
    visual: visualSpecs,
    layout: layoutSpecs,
    resilience: resilienceSpecs,
  };
  const missingDimensions = Array.isArray(raw.missingDimensions)
    ? raw.missingDimensions.filter((d) => typeof d === 'string')
    : NFR_DIMENSION_DEFS.filter((d) => (countsByKey[d.key] || 0) === 0).map((d) => d.key);

  return {
    nfrSpecs: totalNfrSpecs,
    nfrCoverage: {
      a11ySpecs,
      perfSpecs,
      securitySpecs,
      visualSpecs,
      layoutSpecs,
      resilienceSpecs,
      totalNfrSpecs,
      nfrTapes,
      missingDimensions,
    },
  };
}

/**
 * Concise single-line NFR summary for `analyze-coverage.mjs --compact` (<= 22 tokens).
 */
export function formatCompactNfrLine(report) {
  const { nfrCoverage: n } = buildNfrHealthSnapshot(report);
  const miss = n.missingDimensions.length > 0 ? ` | miss=${n.missingDimensions.slice(0, 4).join(',')}` : '';
  return `NFR    | nfr=${n.totalNfrSpecs} a11y=${n.a11ySpecs} perf=${n.perfSpecs} sec=${n.securitySpecs} vis=${n.visualSpecs} lay=${n.layoutSpecs} res=${n.resilienceSpecs}${miss}`;
}

/**
 * Compact NFR health segment for `orchestrate.mjs --compact` `HEALTH | ...` line.
 */
export function formatCompactNfrHealth(healthSnapshot) {
  const { nfrCoverage: n } = buildNfrHealthSnapshot(healthSnapshot);
  return `nfr:${n.totalNfrSpecs} (a11y:${n.a11ySpecs},perf:${n.perfSpecs},sec:${n.securitySpecs},vis:${n.visualSpecs},lay:${n.layoutSpecs},res:${n.resilienceSpecs})`;
}

/**
 * Markdown NFR health bullet for `orchestrate.mjs` blueprint output.
 */
export function formatMarkdownNfrHealth(healthSnapshot) {
  const { nfrCoverage: n } = buildNfrHealthSnapshot(healthSnapshot);
  const missingSuffix =
    n.missingDimensions.length > 0 ? `; missing: ${n.missingDimensions.join(', ')}` : '';
  return `  - **NFR Coverage:** ${n.totalNfrSpecs} spec(s) (a11y:${n.a11ySpecs}, perf:${n.perfSpecs}, security:${n.securitySpecs}, visual:${n.visualSpecs}, layout:${n.layoutSpecs}, resilience:${n.resilienceSpecs}; ${n.nfrTapes} NFR tape(s)${missingSuffix})`;
}

/**
 * Append actionable NFR expansion GATE_OPTIONS for Stages 2-4.
 * Strictly emits schema-valid charters and respects gatePayload limits (<= 20 options, <= 200L label, <= 500L command).
 */
export function appendNfrGateOptions(
  coverage,
  stageOptions,
  whyParts,
  { firstTapeSlug = 'baseline-flow', stageNum = 2, hasRecommended = false, hasTapes = true } = {}
) {
  const { nfrCoverage } = buildNfrHealthSnapshot(coverage);
  const missing = nfrCoverage.missingDimensions;
  if (!Array.isArray(missing) || missing.length === 0) return false;

  const safeSlug = /^[a-z0-9][a-z0-9-]*$/.test(String(firstTapeSlug || ''))
    ? String(firstTapeSlug)
    : 'baseline-flow';
  const maxOptions = Math.min(4, Math.max(0, 19 - stageOptions.length));
  if (maxOptions === 0) return false;

  let emitted = 0;
  for (const dimKey of missing) {
    if (emitted >= maxOptions) break;
    const def = NFR_DIMENSION_DEFS.find((d) => d.key === dimKey);
    if (!def) continue;
    const recPrefix = !hasRecommended && emitted === 0 ? '(Recommended) ' : '';
    const label = `${recPrefix}${def.labelPrefix} — expand '${safeSlug}' (${def.charter})`.slice(0, 200);
    const command = (
      hasTapes
        ? `npx cortex orchestrate --tape clone ${safeSlug} ${safeSlug}-${def.slugSuffix} --charter ${def.charter} --tags @p2,@nfr,${def.tag}`
        : `npx cortex orchestrate --explore start --scenario ${safeSlug}-${def.slugSuffix} --charter ${def.charter}`
    ).slice(0, 500);
    stageOptions.push({
      id: def.optionId,
      label,
      charter: def.charter,
      nfrDimension: def.key,
      stage: stageNum,
      command,
    });
    emitted += 1;
  }

  if (emitted > 0 && Array.isArray(whyParts)) {
    whyParts.push(`Missing NFR coverage dimensions: ${missing.join(', ')}.`);
  }
  return emitted > 0;
}

const CHARTER_TO_NFR_DIM = {
  accessibility: 'a11y',
  'performance-budget': 'perf',
  performance: 'perf',
  'security-hygiene': 'security',
  security: 'security',
  'visual-regression': 'visual',
  visual: 'visual',
  layout: 'layout',
  'chaos-network-500': 'resilience',
  resilience: 'resilience',
};

export function detectOptionNfrDimension(opt, text) {
  if (opt?.nfrDimension && NFR_DIMENSION_DEFS.some((d) => d.key === opt.nfrDimension)) {
    return opt.nfrDimension;
  }
  const explicitCharter = typeof opt?.charter === 'string' ? opt.charter.trim().toLowerCase() : '';
  if (explicitCharter) {
    if (!isNfrCharter(explicitCharter)) return null;
    if (CHARTER_TO_NFR_DIM[explicitCharter]) return CHARTER_TO_NFR_DIM[explicitCharter];
  }
  const haystack =
    typeof text === 'string'
      ? text
      : `${opt?.id || ''} ${opt?.label || ''} ${opt?.charter || ''} ${opt?.command || ''}`.toLowerCase();
  const match = NFR_DIMENSION_DEFS.find((d) => d.textPattern.test(haystack));
  return match ? match.key : null;
}

/**
 * Score a candidate gate option against the active autonomous focus mode.
 */
export function scoreGateOptionForFocus(opt, focus, blueprint) {
  const text = `${opt?.id || ''} ${opt?.label || ''} ${opt?.charter || ''} ${opt?.command || ''}`.toLowerCase();
  const missingDims = Array.isArray(blueprint?.healthSnapshot?.nfrCoverage?.missingDimensions)
    ? blueprint.healthSnapshot.nfrCoverage.missingDimensions
    : [];
  const explicitCharter = typeof opt?.charter === 'string' ? opt.charter.trim().toLowerCase() : '';
  const hasExplicitNonNfrCharter = Boolean(explicitCharter && !isNfrCharter(explicitCharter));
  const optNfrDim = hasExplicitNonNfrCharter ? null : detectOptionNfrDimension(opt, text);
  const isNfrOption = !hasExplicitNonNfrCharter && (Boolean(optNfrDim) || NFR_OPTION_PATTERN.test(text));
  const targetsMissingNfr = Boolean(optNfrDim && missingDims.includes(optNfrDim));

  let delta = 0;
  const reasons = [];

  if (focus === 'baseline') {
    if (/@p0|happy-path|baseline|discover-shards|ci-init/.test(text)) {
      delta += 30;
      reasons.push("matches focus 'baseline'");
    }
  } else if (focus === 'regression') {
    if (/@p1|boundary|negative|clone|regression|ontology-gap|explore/.test(text)) {
      delta += 35;
      reasons.push("matches focus 'regression'");
    }
  } else if (focus === 'nfr') {
    if (isNfrOption) {
      delta += 40;
      reasons.push("matches focus 'nfr'");
      if (targetsMissingNfr) {
        delta += 10;
        reasons.push(`addresses missing NFR dimension '${optNfrDim}'`);
      }
    }
  } else if (focus === 'migrate') {
    if (/wave|migrat/.test(text)) {
      delta += 35;
      reasons.push("matches focus 'migrate'");
    }
  } else if (focus === 'heal') {
    if (/heal-apply|heal|verify/.test(text)) {
      delta += 35;
      reasons.push("matches focus 'heal'");
    }
  } else if (focus === 'full') {
    if (
      /(recommended)|@p0|happy-path|discover-shards|heal-apply|ci-init|clone|ontology-gap|explore/.test(text) ||
      isNfrOption
    ) {
      delta += 20;
      reasons.push("aligned with 'full' coverage progression");
    }
    if (targetsMissingNfr) {
      delta += 8;
      reasons.push(`closes missing NFR gap '${optNfrDim}'`);
    }
  }

  return { delta, reasons };
}

/**
 * Resolve the highest-priority NFR shard pivot target for Stage 1 autonomous mode when focus === 'nfr'.
 */
export function resolveNfrPivotTarget(slug, blueprint, { session = null, isItemQuarantined = null } = {}) {
  const safeSlug = String(slug || 'main').replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'main';
  const missingDims = Array.isArray(blueprint?.healthSnapshot?.nfrCoverage?.missingDimensions)
    ? blueprint.healthSnapshot.nfrCoverage.missingDimensions
    : [];
  const candidates = [
    ...NFR_DIMENSION_DEFS.filter((d) => missingDims.includes(d.key)),
    ...NFR_DIMENSION_DEFS.filter((d) => !missingDims.includes(d.key)),
  ];
  const canCheckQuarantine = Boolean(session && typeof isItemQuarantined === 'function');
  for (const def of candidates) {
    const id = `${safeSlug}-${def.slugSuffix}`;
    const command = `npx cortex orchestrate --explore start --shard ${safeSlug} --scenario ${id} --charter ${def.charter}`.slice(0, 500);
    if (canCheckQuarantine && (isItemQuarantined(session, id) || isItemQuarantined(session, command))) {
      continue;
    }
    return {
      id,
      label: `${def.labelPrefix} on shard '${safeSlug}' (${def.charter})`.slice(0, 200),
      charter: def.charter,
      nfrDimension: def.key,
      shard: safeSlug,
      command,
    };
  }
  return null;
}

/**
 * Find the first unquarantined NFR pivot target across candidate shards (in priority order).
 */
export function pickUnquarantinedNfrShardPivot(candidateSlugs, blueprint, session, isItemQuarantined) {
  const seen = new Set();
  for (const raw of candidateSlugs || []) {
    if (!raw) continue;
    const slug = String(raw).replace(/^.*\//, '').replace(/\.md$/i, '').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    if (session && typeof isItemQuarantined === 'function' && isItemQuarantined(session, slug)) continue;
    const target = resolveNfrPivotTarget(slug, blueprint, { session, isItemQuarantined });
    if (target) return target;
  }
  return null;
}

/**
 * Evaluate autonomous objective completion for `focus === 'nfr'`.
 */
export function evaluateNfrObjectiveComplete(blueprint, session, isItemQuarantined) {
  const focus = session?.objectives?.focus || 'full';
  if (focus !== 'nfr') return { complete: false, reason: null };

  const h = blueprint?.healthSnapshot || {};
  if ((h.uncompiledTapes || 0) > 0 || (h.failingTestArtifacts || 0) > 0) {
    return { complete: false, reason: null };
  }

  const nfr = h.nfrCoverage && typeof h.nfrCoverage === 'object' ? h.nfrCoverage : null;
  const missing = Array.isArray(nfr?.missingDimensions) ? nfr.missingDimensions : null;
  if (nfr && missing && missing.length === 0 && (nfr.totalNfrSpecs || 0) > 0) {
    return {
      complete: true,
      reason: `All NFR coverage dimensions satisfied (${nfr.totalNfrSpecs} NFR spec(s)) with 0 uncompiled tapes and 0 failing artifacts.`,
    };
  }

  const options = Array.isArray(blueprint?.nextAction?.gatePayload?.options)
    ? blueprint.nextAction.gatePayload.options
    : [];
  const remainingNfrOptions = options.filter((o) => {
    if (!o || o.id === 'verify-suite' || o.advisory) return false;
    if (/\s--tape\s+show\b/.test(String(o.command || ''))) return false;
    if (typeof isItemQuarantined === 'function' && (isItemQuarantined(session, o.id) || isItemQuarantined(session, o.command))) {
      return false;
    }
    const explicitCharter = typeof o.charter === 'string' ? o.charter.trim().toLowerCase() : '';
    if (explicitCharter && !isNfrCharter(explicitCharter)) return false;
    const text = `${o.id || ''} ${o.label || ''} ${o.charter || ''} ${o.command || ''}`;
    return Boolean(o.nfrDimension) || NFR_OPTION_PATTERN.test(text);
  });

  if (blueprint?.nextAction?.priority === 7 && h.ciConfigured && remainingNfrOptions.length === 0) {
    return {
      complete: true,
      reason: `NFR focus complete — no remaining unquarantined NFR expansion options (${nfr?.totalNfrSpecs || h.nfrSpecs || 0} NFR spec(s)).`,
    };
  }

  return { complete: false, reason: null };
}
