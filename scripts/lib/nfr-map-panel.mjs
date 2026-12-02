/**
 * System Map NFR & Runtime Health plug-in (`scripts/lib/nfr-map-panel.mjs`).
 * Shared normalization, telemetry merge, model builder, and HTML/JS snippets
 * for `scripts/system-map-reporter.mjs` and `scripts/build-system-map.mjs`.
 * Pure Node.js ESM, zero runtime dependencies.
 */

const MAX_DEFAULT_ITEMS = 200;
const MAX_SHORT_STR = 240;
const MAX_LONG_STR = 400;

function clip(value, maxLen = MAX_SHORT_STR) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

function normRel(value) {
  return clip(String(value ?? '').replace(/\\/g, '/'), MAX_SHORT_STR);
}

/**
 * Normalizes and bounds persisted `runtimeAnomalies` records.
 */
export function normalizeRuntimeAnomalies(raw, maxItems = MAX_DEFAULT_ITEMS) {
  if (!Array.isArray(raw)) return [];
  const cap = Number.isFinite(maxItems) && maxItems > 0 ? Math.floor(maxItems) : MAX_DEFAULT_ITEMS;
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = {
      specFile: normRel(item.specFile),
      testTitle: clip(item.testTitle, MAX_SHORT_STR),
      kind: clip(item.kind || 'unknown', 64),
      message: clip(item.message, MAX_LONG_STR),
    };
    if (item.status !== undefined && item.status !== null && item.status !== '') {
      const n = Number(item.status);
      if (Number.isFinite(n)) entry.status = n;
    }
    if (item.url) entry.url = clip(item.url, MAX_LONG_STR);
    if (item.timestamp) entry.timestamp = clip(item.timestamp, 64);
    out.push(entry);
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * Normalizes and bounds persisted `nfrAnnotations` records.
 */
export function normalizeNfrAnnotations(raw, maxItems = MAX_DEFAULT_ITEMS) {
  if (!Array.isArray(raw)) return [];
  const cap = Number.isFinite(maxItems) && maxItems > 0 ? Math.floor(maxItems) : MAX_DEFAULT_ITEMS;
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const type = clip(item.type, 80);
    if (!type) continue;
    out.push({
      specFile: normRel(item.specFile),
      testTitle: clip(item.testTitle, MAX_SHORT_STR),
      type,
      description: clip(item.description, MAX_LONG_STR),
    });
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * Merges new run telemetry into existing `.coverage-state.json` telemetry,
 * replacing stale entries for re-run `${specFile}::${testTitle}` keys while
 * preserving telemetry for unexecuted specs.
 */
export function mergeCoverageTelemetry(existingState = {}, testResults = []) {
  const executedKeys = new Set();
  const incomingAnomalies = [];
  const incomingAnnotations = [];

  for (const tr of Array.isArray(testResults) ? testResults : []) {
    if (!tr || !tr.specFile || !tr.title) continue;
    const specFile = normRel(tr.specFile);
    const testTitle = clip(tr.title, MAX_SHORT_STR);
    executedKeys.add(`${specFile}::${testTitle}`);

    if (Array.isArray(tr.runtimeAnomalies)) {
      for (const a of tr.runtimeAnomalies) {
        if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
        incomingAnomalies.push({ ...a, specFile: a.specFile || specFile, testTitle: a.testTitle || testTitle });
      }
    }
    if (Array.isArray(tr.nfrAnnotations)) {
      for (const ann of tr.nfrAnnotations) {
        if (!ann || typeof ann !== 'object' || Array.isArray(ann)) continue;
        incomingAnnotations.push({ ...ann, specFile: ann.specFile || specFile, testTitle: ann.testTitle || testTitle });
      }
    }
  }

  const keptAnomalies = normalizeRuntimeAnomalies(existingState?.runtimeAnomalies).filter(
    (a) => !executedKeys.has(`${a.specFile}::${a.testTitle}`)
  );
  const keptAnnotations = normalizeNfrAnnotations(existingState?.nfrAnnotations).filter(
    (a) => !executedKeys.has(`${a.specFile}::${a.testTitle}`)
  );

  return {
    runtimeAnomalies: normalizeRuntimeAnomalies([...keptAnomalies, ...incomingAnomalies]),
    nfrAnnotations: normalizeNfrAnnotations([...keptAnnotations, ...incomingAnnotations]),
  };
}

function classifyAnnotationDimension(type) {
  const t = String(type || '').toLowerCase();
  if (/a11y|accessibility/.test(t)) return 'a11y';
  if (/perf|performance/.test(t)) return 'perf';
  if (/security/.test(t)) return 'security';
  if (/visual/.test(t)) return 'visual';
  if (/layout|responsive/.test(t)) return 'layout';
  if (/resilience|chaos/.test(t)) return 'resilience';
  return 'other';
}

const NFR_TAG_RE = /@(?:nfr|a11y|accessibility|perf|performance|security|visual|layout|responsive|resilience|chaos)\b/i;

/**
 * Builds the `model.nfrHealth` view model for `build-system-map.mjs`.
 */
export function buildSystemMapNfrModel(state = {}, specs = []) {
  const runtimeAnomalies = normalizeRuntimeAnomalies(state?.runtimeAnomalies);
  const nfrAnnotations = normalizeNfrAnnotations(state?.nfrAnnotations);

  const byKind = { pageerror: 0, 'console.error': 0, 'http-5xx': 0, other: 0 };
  for (const a of runtimeAnomalies) {
    if (Object.hasOwn(byKind, a.kind)) byKind[a.kind]++;
    else byKind.other++;
  }

  const byDimension = { a11y: 0, perf: 0, security: 0, visual: 0, layout: 0, resilience: 0, other: 0 };
  for (const ann of nfrAnnotations) {
    const dim = classifyAnnotationDimension(ann.type);
    byDimension[dim]++;
  }

  let nfrSpecCount = 0;
  for (const sp of Array.isArray(specs) ? specs : []) {
    const tags = Array.isArray(sp?.tags) ? sp.tags.join(' ') : '';
    const file = String(sp?.file || sp?.id || '');
    if (NFR_TAG_RE.test(tags) || /(?:^|[/._-])(?:nfr|a11y|perf|security|visual|layout|resilience)(?:[/._-]|$)/i.test(file)) {
      nfrSpecCount++;
    }
  }

  const status = runtimeAnomalies.length > 0 ? 'anomalies' : nfrAnnotations.length > 0 ? 'warnings' : 'clean';

  return {
    summary: {
      anomalyCount: runtimeAnomalies.length,
      byKind,
      annotationCount: nfrAnnotations.length,
      byDimension,
      nfrSpecCount,
      status,
    },
    runtimeAnomalies,
    nfrAnnotations,
  };
}

export const SYSTEM_MAP_NFR_SECTION_HTML =
  '<section id="view-nfr" class="view"><div class="kpis" id="nfr-kpis" style="margin-bottom:16px;"></div><div class="card"><h3 style="margin-top:0;font-size:14px;">Runtime Anomalies (<code>runtime-anomalies.json</code>)</h3><table id="nfr-anomalies-table"></table></div><div class="card"><h3 style="margin-top:0;font-size:14px;">NFR Annotations &amp; Soft Warnings</h3><table id="nfr-annotations-table"></table></div></section>';

export const SYSTEM_MAP_NFR_BIZ_KPI_JS =
  "...(MODEL.nfrHealth?.summary ? [{ val: (Number(MODEL.nfrHealth.summary.anomalyCount) || 0) + ' / ' + (Number(MODEL.nfrHealth.summary.annotationCount) || 0), badge: MODEL.nfrHealth.summary.status === 'anomalies' ? '<span class=\"pill red\">' + (Number(MODEL.nfrHealth.summary.anomalyCount) || 0) + ' Anomalies</span>' : (MODEL.nfrHealth.summary.status === 'warnings' ? '<span class=\"pill amber\">' + (Number(MODEL.nfrHealth.summary.annotationCount) || 0) + ' Warnings</span>' : '<span class=\"pill green\">Clean</span>'), lbl: 'NFR & Runtime Health', sub: (Number(MODEL.nfrHealth.summary.nfrSpecCount) || 0) + ' NFR spec(s) · anomalies / soft warnings' }] : []),";

export const SYSTEM_MAP_NFR_RENDERER_JS = `function renderNfrHealthView(){const k=document.getElementById('nfr-kpis'),aT=document.getElementById('nfr-anomalies-table'),nT=document.getElementById('nfr-annotations-table');if(!k||!aT||!nT)return;const nh=MODEL.nfrHealth;if(!nh||!nh.summary){k.innerHTML='<div class="subtitle">No NFR or runtime anomaly telemetry recorded yet.</div>';aT.innerHTML='';nT.innerHTML='';return;}const s=nh.summary,bk=s.byKind||{},bd=s.byDimension||{};k.innerHTML=[{val:Number(s.anomalyCount)||0,lbl:'Runtime Anomalies',sub:(Number(bk.pageerror)||0)+' pageerror · '+(Number(bk['console.error'])||0)+' console.error · '+(Number(bk['http-5xx'])||0)+' http-5xx'},{val:Number(s.annotationCount)||0,lbl:'NFR Annotations',sub:'a11y '+(Number(bd.a11y)||0)+' · perf '+(Number(bd.perf)||0)+' · sec '+(Number(bd.security)||0)+' · layout '+(Number(bd.layout)||0)},{val:Number(s.nfrSpecCount)||0,lbl:'NFR Specs Tracked',sub:'status: '+esc(s.status||'clean')}].map(x=>'<div class="kpi"><div class="val">'+esc(x.val)+'</div><div class="lbl">'+esc(x.lbl)+'</div><div class="sub">'+esc(x.sub)+'</div></div>').join('');const anoms=Array.isArray(nh.runtimeAnomalies)?nh.runtimeAnomalies:[];aT.innerHTML=anoms.length?'<thead><tr><th>Spec</th><th>Test</th><th>Kind</th><th>Status</th><th>URL</th><th>Message</th></tr></thead><tbody>'+anoms.map(x=>'<tr><td><code>'+esc(x.specFile)+'</code></td><td>'+esc(x.testTitle)+'</td><td><span class="pill '+(x.kind==='http-5xx'||x.kind==='pageerror'?'red':'amber')+'">'+esc(x.kind)+'</span></td><td>'+esc(x.status!=null?x.status:'—')+'</td><td><code>'+esc(x.url||'—')+'</code></td><td>'+esc(x.message)+'</td></tr>').join('')+'</tbody>':'<tbody><tr><td class="subtitle">Zero runtime anomalies recorded.</td></tr></tbody>';const anns=Array.isArray(nh.nfrAnnotations)?nh.nfrAnnotations:[];nT.innerHTML=anns.length?'<thead><tr><th>Spec</th><th>Test</th><th>Type</th><th>Description</th></tr></thead><tbody>'+anns.map(x=>'<tr><td><code>'+esc(x.specFile)+'</code></td><td>'+esc(x.testTitle)+'</td><td><span class="pill amber">'+esc(x.type)+'</span></td><td>'+esc(x.description)+'</td></tr>').join('')+'</tbody>':'<tbody><tr><td class="subtitle">No NFR annotations recorded yet.</td></tr></tbody>';}renderNfrHealthView();`;
