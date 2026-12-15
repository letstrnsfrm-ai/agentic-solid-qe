/**
 * Release-Readiness & Triage-First HTML Renderer for `reports/system-map.html`
 * (`scripts/lib/system-map-html.mjs`).
 *
 * Addresses:
 *   - #149: 3-tab triage nav (`Overview` | `Defects & Gaps` | `Architecture`),
 *           4 core KPIs, Release Verdict Banner, Compact Domain Capability Matrix,
 *           and layer-grouped click-to-drill-down slide-over drawer.
 *   - #150: Properly double-escaped control-char regex in `esc()` (zero raw NUL bytes).
 */
import {
  SYSTEM_MAP_ONTOLOGY_RENDERER_JS,
  SYSTEM_MAP_ONTOLOGY_SECTION_HTML,
} from './ontology/integrations.mjs';
import {
  SYSTEM_MAP_NFR_RENDERER_JS,
  SYSTEM_MAP_NFR_SECTION_HTML,
} from './nfr-map-panel.mjs';
import { SYSTEM_MAP_CSS } from './system-map-styles.mjs';

export function renderSystemMapHtml(model, { liveReload = false } = {}) {
  const safeJson = JSON.stringify(model)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const liveReloadScript = liveReload
    ? `
(function initLiveReload() {
  let lastMtime = null;
  setInterval(async () => {
    try {
      const res = await fetch('/__version', { cache: 'no-store' });
      const data = await res.json();
      if (lastMtime !== null && data.version !== lastMtime) location.reload();
      lastMtime = data.version;
    } catch {}
  }, 1800);
})();`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>System &amp; Business Coverage — Agentic-SOLID-QE</title>
<style>${SYSTEM_MAP_CSS}</style>
</head>
<body>
<header>
  <div>
    <h1>
      <span id="app-title">System &amp; Business Coverage</span>
      <span id="maturity-pill" class="pill purple"></span>
      ${liveReload ? '<span class="pill green"><span class="live-dot"></span>Live Auto-Refresh</span>' : ''}
    </h1>
    <div class="subtitle" id="app-meta"></div>
  </div>
  <div class="header-controls">
    <nav class="top-nav" role="tablist" aria-label="Dashboard Navigation">
      <button class="top-tab active" data-top-tab="overview" id="tab-overview">Overview</button>
      <button class="top-tab" data-top-tab="triage" id="tab-triage">Defects &amp; Gaps <span id="triage-badge" class="pill neutral" style="display:none;">0</span></button>
      <button class="top-tab" data-top-tab="architecture" id="tab-architecture">Architecture</button>
    </nav>
    <button class="icon-btn" id="btn-theme" title="Toggle Light/Dark Theme">Theme</button>
    <button class="icon-btn" id="btn-print" title="Print or Save Executive PDF">Print / PDF</button>
    <span id="generated-at" class="pill neutral"></span>
  </div>
</header>

<main>
  <!-- TAB 1: OVERVIEW (RELEASE READINESS & COMPACT DOMAIN CAPABILITY MATRIX) -->
  <section id="panel-overview" class="panel active">
    <div id="verdict-banner"></div>
    <div class="kpis" id="overview-kpis"></div>
    <div class="toolbar">
      <input type="search" id="biz-search" class="search-input" placeholder="Search domains, routes, journeys, or steps..." />
      <div class="filter-group" id="biz-filters">
        <button class="filter-chip active" data-filter="all">All</button>
        <button class="filter-chip" data-filter="p0">@p0</button>
        <button class="filter-chip" data-filter="ui">UI</button>
        <button class="filter-chip" data-filter="api">API</button>
        <button class="filter-chip" data-filter="attention">Needs Attention</button>
      </div>
    </div>
    <div class="matrix-wrap">
      <table id="domain-matrix"></table>
    </div>
  </section>

  <!-- TAB 2: DEFECTS & GAPS (CONSOLIDATED TRIAGE) -->
  <section id="panel-triage" class="panel">
    <div class="triage-grid">
      <div class="card">
        <h3 style="margin:0 0 10px;font-size:14.5px;">Failing Scenarios</h3>
        <div id="triage-failures"></div>
      </div>
      <div class="card">
        <h3 style="margin:0 0 10px;font-size:14.5px;">Open Product Defects</h3>
        <div id="triage-defects"></div>
      </div>
    </div>
    <div class="triage-grid">
      <div class="card">
        <h3 style="margin:0 0 10px;font-size:14.5px;">Uncovered Domains &amp; Ontology Gaps</h3>
        <div id="triage-gaps"></div>
      </div>
      <div class="card" id="trend-card"></div>
    </div>
  </section>

  <!-- TAB 3: ARCHITECTURE (5 ENGINEERING SUB-VIEWS) -->
  <section id="panel-architecture" class="panel">
    <div class="tabs">
      <button class="tab-btn active" data-tab="arch">Topology</button>
      <button class="tab-btn" data-tab="flows">Session Tapes</button>
      <button class="tab-btn" data-tab="contracts">Contracts</button>
      <button class="tab-btn" data-tab="ontology">Operational QE Ontology</button>
      <button class="tab-btn" data-tab="nfr">NFR &amp; Runtime Health</button>
    </div>
    <section id="view-arch" class="view active">
      <div id="arch-swimlanes"></div>
    </section>
    <section id="view-flows" class="view">
      <div class="flow-grid">
        <div class="card">
          <h3 style="margin-top:0;font-size:14px;">Recorded Session Tapes</h3>
          <div id="flow-list"></div>
        </div>
        <div class="card" id="flow-detail"></div>
      </div>
    </section>
    <section id="view-contracts" class="view">
      <div class="card">
        <h3 style="margin-top:0;font-size:14px;">Domain Shards &amp; Traceability</h3>
        <table id="shard-table"></table>
      </div>
      <div class="card">
        <h3 style="margin-top:0;font-size:14px;">Discovered Backend API Contracts</h3>
        <table id="api-table"></table>
      </div>
    </section>
    ${SYSTEM_MAP_ONTOLOGY_SECTION_HTML}
    ${SYSTEM_MAP_NFR_SECTION_HTML}
  </section>
</main>

<!-- CLICK-TO-DRILL-DOWN SLIDE-OVER DRAWER -->
<div class="drawer-backdrop" id="drawer-backdrop"></div>
<aside class="drawer" id="domain-drawer" aria-hidden="true">
  <div class="drawer-hdr">
    <div>
      <h2 id="drawer-title" style="margin:0;font-size:16px;"></h2>
      <div class="subtitle" id="drawer-meta"></div>
    </div>
    <button class="icon-btn" id="btn-drawer-close" aria-label="Close drawer">Close</button>
  </div>
  <div class="drawer-body" id="drawer-body"></div>
</aside>

<script>
const MODEL = ${safeJson};
const esc = (s) => String(s ?? '').replace(/[\\x00-\\x1f\\x7f\\u202A-\\u202E\\u2066-\\u2069]/g, '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

(function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem('asqe_map_theme'); } catch {}
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', saved || (prefersDark ? 'dark' : 'light'));
})();
document.getElementById('btn-theme').addEventListener('click', () => {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', cur);
  try { localStorage.setItem('asqe_map_theme', cur); } catch {}
});
document.getElementById('btn-print').addEventListener('click', () => window.print());

const EX = MODEL.executive;
document.getElementById('app-title').textContent = MODEL.env.appName + ' — Coverage & Release Readiness';
document.getElementById('maturity-pill').textContent = 'Stage ' + EX.maturity.stage + ' · ' + EX.maturity.name;
document.getElementById('app-meta').textContent =
  (MODEL.env.baseUrl || 'Target URL pending') +
  (EX.lastRunAt ? '  ·  Last Run: ' + new Date(EX.lastRunAt).toLocaleString() : '');
document.getElementById('generated-at').textContent = 'Updated ' + new Date(MODEL.generatedAt).toLocaleString();

function switchTopTab(tabId) {
  document.querySelectorAll('.top-tab').forEach(b => b.classList.toggle('active', b.dataset.topTab === tabId));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tabId));
}
document.querySelectorAll('.top-tab').forEach(btn => btn.addEventListener('click', () => switchTopTab(btn.dataset.topTab)));

// Classify each scenario into one of 4 engineering/stakeholder layers
function classifyScenarioLayer(sc) {
  const tags = (sc.tags || []).map(t => String(t).toLowerCase());
  const hay = (sc.title + ' ' + (sc.specFile || '') + ' ' + tags.join(' ')).toLowerCase();
  if (tags.some(t => /^@(?:security|defect|bug|auth-negative)$/.test(t)) || /security|defect|injection|xss|csrf|unauthorized/.test(hay)) return 'security';
  if (tags.some(t => /^@(?:a11y|perf|nfr|visual|layout|responsive|resilience|chaos)$/.test(t))) return 'nfr';
  if (tags.some(t => /^@(?:api|api-contract|contract)$/.test(t)) || /\\.api\\.spec\\.ts$|api[-_ ]contract/.test(hay)) return 'api';
  return 'ui';
}

const scenarioById = new Map(MODEL.scenarios.map(s => [s.id, { ...s, layer: classifyScenarioLayer(s) }]));
const failingScenarios = [...scenarioById.values()].filter(s => s.executionStatus === 'failed');
const gapDomains = MODEL.domains.filter(d => d.health === 'gap' || d.health === 'explored');
const ontGaps = MODEL.ontology?.gaps || [];
const totalGapCount = gapDomains.length + ontGaps.length;
const totalTriageCount = failingScenarios.length + MODEL.defects.length + totalGapCount;

if (totalTriageCount > 0) {
  const badge = document.getElementById('triage-badge');
  badge.style.display = 'inline-flex';
  badge.textContent = String(totalTriageCount);
  badge.className = 'pill ' + (failingScenarios.length > 0 || MODEL.defects.length > 0 ? 'red' : 'amber');
}

// Release Verdict Banner
(function renderVerdict() {
  const el = document.getElementById('verdict-banner');
  const hasCriticalDefect = MODEL.defects.some(d => /critical|high|p0/i.test(String(d.severity || '')));
  const isBlocked = failingScenarios.length > 0 || hasCriticalDefect;
  const needsReview = !isBlocked && (MODEL.defects.length > 0 || totalGapCount > 0 || (EX.attentionItems || []).length > 0);
  const cls = isBlocked ? 'blocked' : needsReview ? 'review' : 'ready';
  const label = isBlocked ? 'Blocked' : needsReview ? 'Needs Review' : 'Release Ready';
  const pillCls = isBlocked ? 'red' : needsReview ? 'amber' : 'green';
  const detail = isBlocked
    ? (failingScenarios.length + ' failing scenario(s) · ' + MODEL.defects.length + ' open defect(s) require immediate triage.')
    : needsReview
      ? (MODEL.defects.length + ' open defect(s) · ' + totalGapCount + ' coverage/ontology gap(s) to review before release.')
      : ('All ' + EX.automatedScenarios + ' automated journeys covered across ' + MODEL.domains.length + ' domain(s) with zero open defects.');
  el.innerHTML =
    '<div class="verdict ' + cls + '">' +
      '<div><span class="pill ' + pillCls + '" style="margin-right:8px;">' + label + '</span><strong>' + esc(detail) + '</strong></div>' +
      (totalTriageCount > 0 ? '<button class="icon-btn" id="btn-jump-triage">Inspect Defects &amp; Gaps (' + totalTriageCount + ') →</button>' : '') +
    '</div>';
  const jumpBtn = document.getElementById('btn-jump-triage');
  if (jumpBtn) jumpBtn.addEventListener('click', () => switchTopTab('triage'));
})();

// 4 Core KPIs
(function renderOverviewKpis() {
  const execVal = EX.passRatePct !== null ? EX.passRatePct + '%' : (EX.automatedScenarios > 0 ? 'Ready' : '—');
  const execSub = EX.executedScenarios > 0
    ? (EX.passedScenarios + '/' + EX.executedScenarios + ' passed' + (EX.failedScenarios ? ' · ' + EX.failedScenarios + ' failed' : ''))
    : (EX.automatedScenarios + ' automated scenarios ready');
  const cards = [
    { val: execVal, lbl: 'Execution Health', sub: execSub, badge: EX.failedScenarios > 0 ? '<span class="pill red">' + EX.failedScenarios + ' Fail</span>' : (EX.passRatePct === 100 ? '<span class="pill green">Pass</span>' : ''), click: null },
    { val: EX.p0Scenarios, lbl: 'Critical Path (@p0)', sub: EX.smokeScenarios + ' smoke · ' + EX.automatedScenarios + ' total journeys', badge: '', click: null },
    { val: EX.openDefects, lbl: 'Open Product Defects', sub: EX.openDefects > 0 ? 'Click to triage in Defects & Gaps' : 'Zero open regressions', badge: EX.openDefects > 0 ? '<span class="pill red">Triage</span>' : '<span class="pill green">Clean</span>', click: 'triage' },
    { val: totalGapCount, lbl: 'Coverage Gaps', sub: gapDomains.length + ' domain gap(s) · ' + ontGaps.length + ' ontology gap(s)', badge: totalGapCount > 0 ? '<span class="pill amber">Review</span>' : '<span class="pill green">0 Gaps</span>', click: 'triage' },
  ];
  const box = document.getElementById('overview-kpis');
  box.innerHTML = cards.map((k, idx) =>
    '<div class="kpi ' + (k.click ? 'clickable' : '') + '" data-kpi-idx="' + idx + '">' +
      '<div class="val-row"><div class="val">' + esc(k.val) + '</div>' + (k.badge || '') + '</div>' +
      '<div class="lbl">' + esc(k.lbl) + '</div>' +
      '<div class="sub">' + esc(k.sub) + '</div>' +
    '</div>'
  ).join('');
  box.querySelectorAll('.kpi.clickable').forEach(el => el.addEventListener('click', () => switchTopTab('triage')));
})();

// Compact Domain Capability Matrix + Click-to-Drill-Down Drawer
let activeFilter = 'all';
let searchQuery = '';

function getDomainStats(dom) {
  const scs = dom.scenarioIds.map(id => scenarioById.get(id)).filter(Boolean);
  let p0 = 0, ui = 0, api = 0, secNfr = 0;
  for (const s of scs) {
    if (s.isP0) p0++;
    if (s.layer === 'ui') ui++;
    else if (s.layer === 'api') api++;
    else secNfr++;
  }
  return { scs, p0, ui, api, secNfr };
}

function renderDomainMatrix() {
  const table = document.getElementById('domain-matrix');
  const rows = [];
  for (const dom of MODEL.domains) {
    const st = getDomainStats(dom);
    if (activeFilter === 'p0' && st.p0 === 0) continue;
    if (activeFilter === 'ui' && st.ui === 0) continue;
    if (activeFilter === 'api' && st.api === 0) continue;
    if (activeFilter === 'attention' && dom.health !== 'attention' && dom.health !== 'gap' && dom.defectCount === 0 && dom.failedCount === 0) continue;
    if (searchQuery) {
      const hay = (dom.title + ' ' + dom.ownerSquad + ' ' + dom.routes.join(' ') + ' ' + st.scs.map(s => s.title + ' ' + s.steps.join(' ')).join(' ')).toLowerCase();
      if (!hay.includes(searchQuery)) continue;
    }
    const healthPill = dom.health === 'healthy' ? '<span class="pill green">Covered</span>'
      : dom.health === 'attention' ? '<span class="pill red">Needs Attention</span>'
      : dom.health === 'explored' ? '<span class="pill amber">Explored Only</span>'
      : '<span class="pill amber">Uncovered Gap</span>';
    const num = (n, cls) => n > 0 ? '<span class="pill ' + cls + '">' + n + '</span>' : '<span class="num-zero">0</span>';
    rows.push(
      '<tr class="matrix-row" data-domid="' + esc(dom.id) + '">' +
        '<td><strong>' + esc(dom.title) + '</strong><div class="subtitle">' + esc(dom.ownerSquad) + (dom.routes.length ? ' · ' + dom.routes.slice(0, 3).map(r => '<code>' + esc(r) + '</code>').join(' ') : '') + '</div></td>' +
        '<td class="num-cell">' + num(st.p0, 'purple') + '</td>' +
        '<td class="num-cell">' + num(st.ui, 'neutral') + '</td>' +
        '<td class="num-cell">' + num(st.api, 'neutral') + '</td>' +
        '<td class="num-cell">' + num(st.secNfr, 'neutral') + '</td>' +
        '<td class="num-cell">' + num(dom.defectCount || 0, 'red') + '</td>' +
        '<td>' + healthPill + '</td>' +
      '</tr>'
    );
  }
  table.innerHTML =
    '<thead><tr><th>Domain &amp; Routes</th><th class="num-cell">@p0</th><th class="num-cell">UI</th><th class="num-cell">API</th><th class="num-cell">Sec/NFR</th><th class="num-cell">Defects</th><th>Health</th></tr></thead>' +
    '<tbody>' + (rows.length ? rows.join('') : '<tr><td colspan="7" class="subtitle">No domains match the current filter.</td></tr>') + '</tbody>';
  table.querySelectorAll('.matrix-row').forEach(tr => tr.addEventListener('click', () => openDomainDrawer(tr.dataset.domid)));
}

const drawer = document.getElementById('domain-drawer');
const backdrop = document.getElementById('drawer-backdrop');
function closeDrawer() { drawer.classList.remove('open'); backdrop.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); }
document.getElementById('btn-drawer-close').addEventListener('click', closeDrawer);
backdrop.addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

function openDomainDrawer(domId) {
  const dom = MODEL.domains.find(d => d.id === domId);
  if (!dom) return;
  const st = getDomainStats(dom);
  document.getElementById('drawer-title').textContent = dom.title;
  document.getElementById('drawer-meta').innerHTML =
    'Owner: <strong>' + esc(dom.ownerSquad) + '</strong>' +
    (dom.routes.length ? ' · ' + dom.routes.map(r => '<code>' + esc(r) + '</code>').join(' ') : '');
  const groups = [
    { key: 'ui', title: 'UI Journeys' },
    { key: 'api', title: 'API & Contracts' },
    { key: 'security', title: 'Security & Defect Probes' },
    { key: 'nfr', title: 'NFR & Quality' },
  ];
  const sections = groups.map(g => {
    const items = st.scs.filter(s => s.layer === g.key);
    if (!items.length) return '';
    return '<div class="layer-group"><div class="layer-hdr"><span>' + g.title + '</span><span class="pill neutral">' + items.length + '</span></div>' +
      items.map(sc => {
        const dotCls = sc.executionStatus === 'passed' ? 'passed' : sc.executionStatus === 'failed' ? 'failed' : sc.lifecycle === 'automated' ? 'automated' : 'explored';
        const statusPill = sc.executionStatus === 'passed' ? '<span class="pill green">Passed</span>' : sc.executionStatus === 'failed' ? '<span class="pill red">Failed</span>' : sc.lifecycle === 'explored-only' ? '<span class="pill amber">Explored</span>' : '<span class="pill neutral">Automated</span>';
        return '<div class="scenario-item"><div class="scenario-row">' +
          '<div class="scenario-title"><span class="status-dot ' + dotCls + '"></span><span>' + esc(sc.title) + '</span></div>' +
          '<div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">' + (sc.isP0 ? '<span class="pill purple">@p0</span>' : '') + '<span class="pill neutral">' + sc.steps.length + ' steps</span>' + statusPill + '</div>' +
        '</div><div class="journey-steps">' +
          (sc.steps.length ? '<ol>' + sc.steps.map(step => '<li>' + esc(step) + '</li>').join('') + '</ol>' : '<div class="subtitle">' + esc(sc.specFile || sc.tapeId || 'Automated verification') + '</div>') +
        '</div></div>';
      }).join('') + '</div>';
  }).filter(Boolean);
  const body = document.getElementById('drawer-body');
  body.innerHTML = sections.length ? sections.join('') : '<div class="subtitle">No automated journeys mapped to this domain yet.</div>';
  body.querySelectorAll('.scenario-row').forEach(r => r.addEventListener('click', () => r.parentElement.classList.toggle('open')));
  drawer.classList.add('open');
  backdrop.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
}

document.getElementById('biz-search').addEventListener('input', (e) => { searchQuery = e.target.value.trim().toLowerCase(); renderDomainMatrix(); });
document.querySelectorAll('.filter-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    activeFilter = chip.dataset.filter;
    renderDomainMatrix();
  });
});

// TAB 2: DEFECTS & GAPS
(function renderTriageTab() {
  document.getElementById('triage-failures').innerHTML = failingScenarios.length
    ? failingScenarios.map(s => '<div class="flow-item"><span class="pill red">Failed</span> <strong>' + esc(s.title) + '</strong><div class="subtitle" style="margin-top:3px;"><code>' + esc(s.specFile || '') + '</code></div></div>').join('')
    : '<div class="subtitle">Zero failing scenarios in the latest execution.</div>';
  document.getElementById('triage-defects').innerHTML = MODEL.defects.length
    ? MODEL.defects.map(d => '<div class="flow-item"><span class="pill red">' + esc(d.severity) + '</span> <strong>' + esc(d.title) + '</strong><div class="subtitle" style="margin-top:3px;">' + esc(d.route) + (d.endpoint ? ' · <code>' + esc(d.endpoint) + '</code>' : '') + '</div></div>').join('')
    : '<div class="subtitle">Zero open product defects documented in <code>defects/</code>.</div>';
  const gapItems = [
    ...gapDomains.map(d => '<div class="flow-item"><span class="pill amber">' + (d.health === 'explored' ? 'Explored Only' : 'Domain Gap') + '</span> <strong>' + esc(d.title) + '</strong><div class="subtitle">' + esc(d.ownerSquad) + '</div></div>'),
    ...ontGaps.map(g => '<div class="flow-item"><span class="pill ' + (g.priority === 'p0' ? 'red' : 'amber') + '">' + esc((g.priority || 'p1').toUpperCase() + ' · ' + g.kind) + '</span> <strong>' + esc(g.target) + '</strong><div class="subtitle">' + esc(g.summary) + '</div></div>'),
  ];
  document.getElementById('triage-gaps').innerHTML = gapItems.length ? gapItems.join('') : '<div class="subtitle">No uncovered domains or ontology gaps detected.</div>';

  // Coverage Velocity Sparkline
  const box = document.getElementById('trend-card');
  const pts = MODEL.trend || [];
  if (pts.length <= 1) {
    const cur = pts[0] || { automatedScenarios: EX.automatedScenarios };
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:14px;">Coverage Velocity</strong><span class="pill neutral">Baseline</span></div><div class="subtitle" style="margin-top:8px;">Tracking <strong>' + cur.automatedScenarios + '</strong> automated scenario(s). Velocity will chart here as new waves land.</div>';
    return;
  }
  const w = 320, h = 76, pad = 6;
  const maxVal = Math.max(1, ...pts.map(p => p.automatedScenarios));
  const coords = pts.map((p, i) => ({ x: Math.round((pad + (i / (pts.length - 1)) * (w - pad * 2)) * 10) / 10, y: Math.round((h - pad - (p.automatedScenarios / maxVal) * (h - pad * 2)) * 10) / 10, p }));
  const poly = coords.map(c => c.x + ',' + c.y).join(' ');
  const area = pad + ',' + (h - pad) + ' ' + poly + ' ' + (w - pad) + ',' + (h - pad);
  box.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:14px;">Coverage Velocity</strong><span class="pill green">' + pts[0].automatedScenarios + ' → ' + pts[pts.length - 1].automatedScenarios + ' scenarios</span></div>' +
    '<svg width="100%" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="margin-top:8px;"><polygon points="' + area + '" fill="rgba(2,132,199,0.14)" /><polyline points="' + poly + '" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />' +
    coords.map(c => '<circle cx="' + c.x + '" cy="' + c.y + '" r="3" fill="var(--accent)"><title>' + esc(c.p.label + ': ' + c.p.automatedScenarios + ' scenarios') + '</title></circle>').join('') +
    '</svg><div class="subtitle" style="display:flex;justify-content:space-between;font-size:11px;"><span>' + esc(pts[0].label) + '</span><span>' + pts.length + ' milestones</span><span>Now</span></div>';
})();

// TAB 3: ARCHITECTURE SUB-PILLS
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('view-' + btn.dataset.tab).classList.add('active');
  });
});

function renderEngineeringTopology() {
  const wrap = document.getElementById('arch-swimlanes');
  const renderList = (arr) => arr.length ? arr.slice(0, 12).map(x => '<div><code>' + esc(x) + '</code></div>').join('') + (arr.length > 12 ? '<div class="subtitle">+' + (arr.length - 12) + ' more</div>' : '') : '<span class="subtitle">—</span>';
  wrap.innerHTML = MODEL.domains.map(d =>
    '<div class="arch-swimlane"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">' +
      '<div><strong>' + esc(d.title) + '</strong> <span class="pill neutral">' + esc(d.ownerSquad) + '</span></div>' +
      '<div class="subtitle">' + d.routes.map(r => '<code>' + esc(r) + '</code>').join(' ') + '</div></div>' +
      '<div class="arch-cols">' +
        '<div class="lane"><h4>Pages &amp; Steps (' + (d.engineering.pages.length + d.engineering.steps.length) + ')</h4>' + renderList([...d.engineering.pages, ...d.engineering.steps]) + '</div>' +
        '<div class="lane"><h4>UI Components (' + d.engineering.components.length + ')</h4>' + renderList(d.engineering.components) + '</div>' +
        '<div class="lane"><h4>State Seeders (' + d.engineering.seeders.length + ')</h4>' + renderList(d.engineering.seeders) + '</div>' +
        '<div class="lane"><h4>Backend APIs (' + d.engineering.apis.length + ')</h4>' + renderList(d.engineering.apis) + '</div>' +
      '</div></div>'
  ).join('');
}

let selectedTape = 0;
function renderEngineeringFlows() {
  const list = document.getElementById('flow-list');
  const detail = document.getElementById('flow-detail');
  if (!MODEL.tapes.length) {
    list.innerHTML = '<div class="subtitle">No Session Tapes recorded.</div>';
    detail.innerHTML = '';
    return;
  }
  list.innerHTML = MODEL.tapes.map((t, i) =>
    '<div class="flow-item ' + (i === selectedTape ? 'active' : '') + '" data-idx="' + i + '"><div style="font-weight:600;font-size:13px;">' + esc(t.title) + '</div><div style="margin-top:4px;display:flex;gap:5px;flex-wrap:wrap;"><span class="pill neutral">' + esc(t.charter) + '</span>' + t.tags.map(tg => '<span class="pill green">' + esc(tg) + '</span>').join('') + '</div></div>'
  ).join('');
  list.querySelectorAll('.flow-item').forEach(el => el.addEventListener('click', () => { selectedTape = Number(el.dataset.idx); renderEngineeringFlows(); }));
  const t = MODEL.tapes[selectedTape];
  detail.innerHTML =
    '<div style="margin-bottom:10px;"><h3 style="margin:0;font-size:15px;">' + esc(t.title) + '</h3><div class="subtitle">Scenario: <code>' + esc(t.scenarioId) + '</code> · Persona: <code>' + esc(t.personaRole) + '</code></div></div>' +
    t.businessSteps.map((s, idx) =>
      '<div class="seq-step"><div style="display:flex;justify-content:space-between;align-items:center;"><strong>' + (idx + 1) + '. ' + esc(s.title) + '</strong>' + (s.pageRoute ? '<span class="pill neutral">' + esc(s.pageRoute) + '</span>' : '') + '</div>' +
      '<div class="seq-row">' +
        '<div class="lane"><h4>Interaction</h4>' + (s.actions.length ? s.actions.map(a => '<div><code>' + esc(a.action) + '</code> ' + esc(a.intent) + '</div>').join('') : '<span class="subtitle">Assertion</span>') + '</div>' +
        '<div class="lane"><h4>Components</h4>' + (s.components.length ? s.components.map(c => '<div><code>' + esc(c) + '</code></div>').join('') : '<span class="subtitle">—</span>') + '</div>' +
        '<div class="lane"><h4>Backend APIs</h4>' + (s.apis.length ? s.apis.map(api => '<span class="api-badge">' + esc(api.method) + ' ' + esc(api.urlPattern) + ' → ' + esc(api.expectedStatus) + '</span><div class="schema">' + esc(api.responseSchemaSummary) + '</div>').join('') : '<span class="subtitle">Client-side</span>') + '</div>' +
        '<div class="lane"><h4>Outcome</h4>' + (s.outcomes.length ? s.outcomes.map(o => '<div><code>' + esc(o.assertionType) + '</code> ' + esc(o.description) + '</div>').join('') : '<span class="subtitle">Advances flow</span>') + '</div>' +
      '</div></div>'
    ).join('');
}

function renderContractsTable() {
  document.getElementById('shard-table').innerHTML =
    '<thead><tr><th>Shard</th><th>Owner</th><th>Routes</th><th>Automated</th><th>Status</th><th>Last Verified</th></tr></thead><tbody>' +
    MODEL.shards.map(s => '<tr><td><strong>' + esc(s.title) + '</strong><br/><code>' + esc(s.file) + '</code></td><td>' + esc(s.ownerSquad) + '</td><td>' + s.routes.map(r => '<code>' + esc(r) + '</code>').join(' ') + '</td><td>' + (s.automatedCount || 0) + '</td><td>' + (s.isCovered ? '<span class="pill green">Covered</span>' : '<span class="pill amber">Uncovered</span>') + '</td><td>' + esc(s.lastVerified || '—') + '</td></tr>').join('') + '</tbody>';
  document.getElementById('api-table').innerHTML = MODEL.apis.length
    ? '<thead><tr><th>Endpoint</th><th>Expected HTTP</th><th>Client</th><th>Scenarios</th></tr></thead><tbody>' + MODEL.apis.map(a => '<tr><td><code>' + esc(a.method + ' ' + a.urlPattern) + '</code></td><td>' + esc(a.expectedStatus) + '</td><td><code>' + esc(a.clientCandidate || '—') + '</code></td><td>' + a.scenarios.map(sc => '<code>' + esc(sc) + '</code>').join(' ') + '</td></tr>').join('') + '</tbody>'
    : '<tbody><tr><td class="subtitle">No API network contracts recorded yet.</td></tr></tbody>';
}

renderDomainMatrix();
renderEngineeringTopology();
renderEngineeringFlows();
renderContractsTable();
${SYSTEM_MAP_ONTOLOGY_RENDERER_JS}
${SYSTEM_MAP_NFR_RENDERER_JS}
${liveReloadScript}
</script>
</body>
</html>`;
}
