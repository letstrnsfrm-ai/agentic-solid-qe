/**
 * Enterprise Test-Depth Planner (`scripts/lib/test-depth-planner.mjs`).
 * Deterministic, zero-LLM static classifier that scores suites and modules across 4 enterprise
 * test dimensions (CRUD/Workflow, Negative/Boundary, RBAC/Authz, NFR) plus shallow visibility-only
 * ratio so `cortex gaps`, `cortex orchestrate`, and `cortex ci-summary` steer agents away from
 * shallow smoke bloat toward genuine enterprise regression depth.
 */

const DIMENSIONS = ['crudWorkflow', 'negativeBoundary', 'rbacAuthz', 'nfr'];

const CRUD_WORKFLOW_RE =
  /\.(?:create|add|save|update|edit|delete|remove|checkout|completeCheckout|placeOrder|submit|register|invite|upload|post|put|patch|postJson|deleteJson|seed)[A-Za-z0-9_]*\s*\(/i;
const NEGATIVE_BOUNDARY_RE =
  /\b(?:invalid|wrong|empty|required|error|no\s+match|no\s+such|locked|boundary|overflow|reject|denied|400|422|errorBanner|errorAlert|validationMessages)\b/i;
const RBAC_AUTHZ_RE =
  /\b(?:asPersona|storageState|401|403|unauthorized|forbidden|permission|rbac|logout|adminUser|unauthenticated|role)\b/i;
const NFR_RE =
  /\b(?:a11yCollector|perfCollector|securityCollector|layoutCollector)\b|@(?:nfr|a11y|perf|security)\b/i;

function stripCommentsSimple(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\r\n]*/g, '$1');
}

function moduleNameFromSpec(relFile) {
  const norm = String(relFile || '').replace(/\\/g, '/').replace(/^tests\//, '');
  const parts = norm.split('/').filter(Boolean);
  if (parts.length >= 2) return parts[0];
  return (parts[0] || 'root').replace(/\.spec\.ts$/, '');
}

/**
 * Splits a spec file into individual `{ title, body }` test blocks using brace matching.
 */
export function extractTestBlocks(rawContent) {
  const code = stripCommentsSimple(rawContent);
  const blocks = [];
  const testCallRe = /\btest(?:\.(?:skip|fixme|only))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
  let match;
  while ((match = testCallRe.exec(code)) !== null) {
    const title = match[2];
    const arrowIdx = code.indexOf('=>', match.index + match[0].length);
    if (arrowIdx === -1) continue;
    const braceStart = code.indexOf('{', arrowIdx + 2);
    if (braceStart === -1) continue;
    let depth = 0;
    let i = braceStart;
    while (i < code.length) {
      const ch = code[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
      i += 1;
    }
    blocks.push({ title, body: code.slice(braceStart, i + 1) });
  }
  return blocks;
}

function classifySingleTest(title, body, { isDatasetMatrix = false } = {}) {
  const combined = `${title}\n${body}`;
  const crudWorkflow =
    CRUD_WORKFLOW_RE.test(body) || /\b(?:create|edit|update|delete|checkout|save|revert)\b/i.test(title);
  const negativeBoundary = NEGATIVE_BOUNDARY_RE.test(combined);
  const rbacAuthz = RBAC_AUTHZ_RE.test(combined);
  const nfr = NFR_RE.test(combined);
  const dataDriven = isDatasetMatrix || /\bscenario\.data\b|\.\s*datasets\s*\(\s*\)/.test(body);

  const totalExpects = (body.match(/\bexpect(?:\.soft)?\s*\(/g) || []).length;
  const visExpects = (body.match(/\.toBe(?:Visible|Attached|Hidden)\s*\(/g) || []).length;
  const shallowVisibilityOnly =
    totalExpects > 0 && visExpects === totalExpects && !crudWorkflow && !negativeBoundary && !rbacAuthz && !nfr && !dataDriven;

  return { crudWorkflow, negativeBoundary, rbacAuthz, nfr, dataDriven, shallowVisibilityOnly };
}

function scoreDimensions(counts, totalTests) {
  if (totalTests === 0) return { depthScore: 0, shallowRatioPct: 0, missingDimensions: [...DIMENSIONS] };
  const covered = DIMENSIONS.filter((d) => counts[d] > 0);
  const missingDimensions = DIMENSIONS.filter((d) => counts[d] === 0);
  const shallowRatioPct = Math.round((counts.shallowVisibilityOnly / totalTests) * 100);
  const baseScore = covered.length * 25;
  const shallowPenalty = shallowRatioPct > 40 ? Math.min(20, Math.round((shallowRatioPct - 40) * 0.4)) : 0;
  return {
    depthScore: Math.max(0, Math.min(100, baseScore - shallowPenalty)),
    shallowRatioPct,
    missingDimensions,
  };
}

/**
 * Analyzes `Array<{ file, rawContent?, content? }>` specs into per-module and suite-level enterprise test depth.
 */
export function analyzeTestDepth(specsWithContent = []) {
  const suiteCounts = { crudWorkflow: 0, negativeBoundary: 0, rbacAuthz: 0, nfr: 0, dataDriven: 0, shallowVisibilityOnly: 0 };
  let totalTests = 0;
  const byModule = new Map();

  for (const spec of specsWithContent) {
    const file = String(spec?.file || '');
    if (!file || /\.setup\.ts$/.test(file)) continue;
    const mod = moduleNameFromSpec(file);
    if (!byModule.has(mod)) {
      byModule.set(mod, {
        module: mod,
        specs: [],
        totalTests: 0,
        counts: { crudWorkflow: 0, negativeBoundary: 0, rbacAuthz: 0, nfr: 0, dataDriven: 0, shallowVisibilityOnly: 0 },
      });
    }
    const modRec = byModule.get(mod);
    modRec.specs.push(file);

    const rawSrc = spec.rawContent ?? spec.content ?? '';
    const isDatasetMatrix = /\bfor\s*\([^)]*\.datasets\s*\(\s*\)\s*\)/.test(stripCommentsSimple(rawSrc));
    const blocks = extractTestBlocks(rawSrc);
    for (const blk of blocks) {
      totalTests += 1;
      modRec.totalTests += 1;
      const cls = classifySingleTest(blk.title, blk.body, { isDatasetMatrix });
      for (const key of Object.keys(suiteCounts)) {
        if (cls[key]) {
          suiteCounts[key] += 1;
          modRec.counts[key] += 1;
        }
      }
    }
  }

  const modules = [...byModule.values()]
    .map((m) => ({
      ...m,
      ...scoreDimensions(m.counts, m.totalTests),
    }))
    .sort((a, b) => a.depthScore - b.depthScore || b.shallowRatioPct - a.shallowRatioPct || a.module.localeCompare(b.module));

  const suiteScore = scoreDimensions(suiteCounts, totalTests);
  const topRecommendations = [];

  for (const m of modules) {
    if (m.totalTests === 0) continue;
    if (m.missingDimensions.length === 0 && m.shallowRatioPct <= 40) continue;
    const primaryGap = m.missingDimensions[0] || 'crudWorkflow';
    topRecommendations.push({
      module: m.module,
      primaryGap,
      missingDimensions: m.missingDimensions,
      shallowRatioPct: m.shallowRatioPct,
      depthScore: m.depthScore,
      message: `Module '${m.module}' (depth ${m.depthScore}/100, ${m.shallowRatioPct}% shallow): missing [${m.missingDimensions.join(', ')}] — add ${primaryGap} coverage instead of visibility-only checks.`,
    });
    if (topRecommendations.length >= 5) break;
  }

  return {
    totalTests,
    counts: suiteCounts,
    ...suiteScore,
    modules,
    topRecommendations,
  };
}

export function formatCompactTestDepthLine(report) {
  const d = report?.testDepth;
  if (!d || d.totalTests === 0) return '';
  const c = d.counts || {};
  const gaps = d.missingDimensions?.length ? d.missingDimensions.join(',') : 'none';
  return `DEPTH  | score=${d.depthScore}/100 | shallow=${d.shallowRatioPct}% | crud=${c.crudWorkflow || 0} neg=${c.negativeBoundary || 0} rbac=${c.rbacAuthz || 0} nfr=${c.nfr || 0} | gaps=[${gaps}]`;
}

/**
 * Injects up to 2 prioritized depth-gap actions into orchestrate `GATE_OPTIONS`.
 */
export function appendTestDepthGateOptions(stageOptions, coverage) {
  const recs = coverage?.testDepth?.topRecommendations || [];
  if (!Array.isArray(stageOptions) || recs.length === 0) return false;
  let added = false;
  for (const rec of recs.slice(0, 2)) {
    const safeMod = String(rec.module || 'app').replace(/[^a-zA-Z0-9_-]/g, '-');
    const id = `depth-gap-${safeMod}-${rec.primaryGap}`;
    if (stageOptions.some((o) => o.id === id)) continue;
    const cmd =
      rec.primaryGap === 'nfr'
        ? 'npx cortex orchestrate --autonomous start --focus nfr'
        : `npx cortex reuse --route ${safeMod}`;
    stageOptions.push({
      id,
      label: `Deepen '${rec.module}' (${rec.depthScore}/100, ${rec.shallowRatioPct}% shallow): add ${rec.primaryGap} coverage`,
      command: cmd,
    });
    added = true;
  }
  return added;
}

/**
 * Renders a compact GFM Markdown section for `cortex ci-summary`.
 */
export function renderTestDepthMarkdown(testDepth) {
  if (!testDepth || !testDepth.totalTests) return [];
  const c = testDepth.counts || {};
  const lines = [
    '### Enterprise Test-Depth Profile',
    '',
    `**Depth Score:** ${Number(testDepth.depthScore) || 0}/100 · **Total Tests:** ${Number(testDepth.totalTests) || 0} · **Shallow Visibility-Only:** ${Number(testDepth.shallowRatioPct) || 0}%`,
    '',
    '| Dimension | Tests | Status |',
    '|---|---:|:---:|',
    `| CRUD / Workflow | ${Number(c.crudWorkflow) || 0} | ${(c.crudWorkflow || 0) > 0 ? '✅' : '⬜'} |`,
    `| Negative / Boundary | ${Number(c.negativeBoundary) || 0} | ${(c.negativeBoundary || 0) > 0 ? '✅' : '⬜'} |`,
    `| RBAC / Authz | ${Number(c.rbacAuthz) || 0} | ${(c.rbacAuthz || 0) > 0 ? '✅' : '⬜'} |`,
    `| NFR (\`@nfr\`) | ${Number(c.nfr) || 0} | ${(c.nfr || 0) > 0 ? '✅' : '⬜'} |`,
    '',
  ];
  if (Array.isArray(testDepth.topRecommendations) && testDepth.topRecommendations.length > 0) {
    lines.push(`**Top Depth Gap:** ${testDepth.topRecommendations[0].message}`);
    lines.push('');
  }
  return lines;
}
