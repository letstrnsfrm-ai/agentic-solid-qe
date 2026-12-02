import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('./') &&
      !specifier.endsWith('.ts') &&
      !specifier.endsWith('.js') &&
      !specifier.endsWith('.mjs') &&
      context.parentURL?.endsWith('.ts')
    ) {
      const candidate = path.resolve(path.dirname(fileURLToPath(context.parentURL)), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { PerformanceCollector } = await import('../../src/shared/nfr/performance.collector.ts');
const { AccessibilityCollector } = await import('../../src/shared/nfr/accessibility.collector.ts');
const { SecurityHygieneCollector } = await import('../../src/shared/nfr/security.collector.ts');
const { auditCspStrength, auditStorageEntries } = await import('../../src/shared/nfr/security.helpers.ts');
const { LayoutCollector } = await import('../../src/shared/nfr/layout.collector.ts');
const { attachRuntimeGuard, isStrictRuntimeGuardEnabled } = await import('../../src/shared/nfr/runtime-guard.ts');
const { NfrBudgetBuilder } = await import('../../src/data/nfr-budget.builder.ts');

async function withGlobals(overrides, fn) {
  const prev = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  try {
    return await fn();
  } finally {
    for (const [k, desc] of prev.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  }
}

function makeMockElement(tag, attrs = {}, opts = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const matchesToken = (node, sel) => {
    const t = node.tagName.toLowerCase();
    return (
      sel === t ||
      (sel === 'a[href]' && t === 'a' && node.hasAttribute('href')) ||
      (sel === '[hidden]' && node.hasAttribute('hidden')) ||
      (sel === '[aria-hidden="true"]' && node.getAttribute('aria-hidden') === 'true') ||
      (sel === '[role="main"]' && node.getAttribute('role') === 'main')
    );
  };
  const el = {
    tagName: tag.toUpperCase(),
    textContent: opts.textContent ?? '',
    children: opts.children ?? [],
    parent: opts.parent ?? null,
    complete: opts.complete ?? true,
    naturalWidth: opts.naturalWidth ?? 100,
    currentSrc: opts.currentSrc ?? '',
    alt: attrs.alt ?? '',
    hasAttribute: (k) => attrMap.has(k),
    getAttribute: (k) => (attrMap.has(k) ? String(attrMap.get(k)) : null),
    matches: (sel) => sel.split(',').map((s) => s.trim().toLowerCase()).some((w) => matchesToken(el, w)),
    closest: (sel) => {
      const wants = sel.split(',').map((s) => s.trim().toLowerCase());
      let cur = el;
      while (cur) {
        if (wants.some((w) => matchesToken(cur, w))) return cur;
        cur = cur.parent;
      }
      return null;
    },
    querySelectorAll: (sel) => {
      if (opts.querySelectorAll) return opts.querySelectorAll(sel);
      if (sel === 'img') return el.children.filter((c) => c.tagName === 'IMG');
      if (sel === 'svg title') return el.children.filter((c) => c.tagName === 'TITLE');
      return [];
    },
  };
  for (const child of el.children) child.parent = el;
  return el;
}

test('NfrBudgetBuilder preserves existing methods and exposes M2 additive fields & aliases', () => {
  const a11y = NfrBudgetBuilder.wcagAA();
  assert.equal(a11y.allowFallbackDomScan, false);
  assert.equal(NfrBudgetBuilder.wcagAAFallbackDom().allowFallbackDomScan, true);

  const perf = NfrBudgetBuilder.webVitalsStandard();
  assert.equal(perf.maxInpMs, 200);
  assert.equal(perf.maxTbtMs, 300);
  assert.equal(perf.maxTransferBytes, 5 * 1024 * 1024);
  assert.equal(perf.maxRequests, 100);
  assert.deepEqual(NfrBudgetBuilder.webVitals({ maxInpMs: 150 }).maxInpMs, 150);

  const sec = NfrBudgetBuilder.securityBaseline();
  assert.equal(sec.checkStorageSecrets, true);
  assert.equal(sec.checkCspStrength, true);
  assert.equal(NfrBudgetBuilder.securityHygiene({ checkCspStrength: false }).checkCspStrength, false);

  const layout = NfrBudgetBuilder.layout({ maxOverflowPx: 4 });
  assert.equal(layout.checkHorizontalOverflow, true);
  assert.equal(layout.maxOverflowPx, 4);
  assert.equal(layout.checkBrokenImages, true);
  assert.deepEqual(layout.allowBrokenImagePatterns, []);

  const guard = NfrBudgetBuilder.runtimeGuard();
  assert.equal(guard.failOnRuntimeAnomalies, undefined);
  assert.equal(NfrBudgetBuilder.runtimeGuard({ failOnRuntimeAnomalies: true }).failOnRuntimeAnomalies, true);
});

test('PerformanceCollector captures buffered CLS (!hadRecentInput), INP, TBT, and resource budgets', async () => {
  const bufferedByType = {
    'largest-contentful-paint': [{ startTime: 1234.56 }],
    'layout-shift': [
      { value: 0.08, hadRecentInput: false },
      { value: 0.5, hadRecentInput: true },
      { value: 0.04, hadRecentInput: false },
    ],
    longtask: [{ duration: 120 }, { duration: 40 }, { duration: 90 }],
    event: [
      { interactionId: 0, duration: 400 },
      { interactionId: 1, duration: 95 },
      { interactionId: 2, duration: 185 },
    ],
  };

  class MockPerformanceObserver {
    constructor(cb) { this.cb = cb; }
    observe(opts) {
      const entries = bufferedByType[opts.type] ?? [];
      this.cb({ getEntries: () => entries });
    }
    disconnect() {}
  }

  const mockPerf = {
    getEntriesByType(type) {
      if (type === 'navigation') {
        return [{ requestStart: 10, responseStart: 110, domContentLoadedEventEnd: 450, loadEventEnd: 900 }];
      }
      if (type === 'paint') return [{ name: 'first-contentful-paint', startTime: 320 }];
      if (type === 'resource') {
        return [{ transferSize: 120000, encodedBodySize: 115000 }, { transferSize: 80000 }, { transferSize: 0, encodedBodySize: 25000 }];
      }
      return [];
    },
  };

  const mockPage = {
    url: () => 'https://example.test/catalog',
    evaluate: (fn) => fn(),
  };

  const collector = new PerformanceCollector();
  const snapshot = await withGlobals(
    { performance: mockPerf, PerformanceObserver: MockPerformanceObserver },
    () => collector.capture(mockPage)
  );

  assert.equal(snapshot.lcpMs, 1234.56);
  assert.equal(snapshot.cls, 0.12);
  assert.equal(snapshot.tbtMs, 110);
  assert.equal(snapshot.inpMs, 185);
  assert.equal(snapshot.transferBytes, 225000);
  assert.equal(snapshot.requestCount, 3);

  const policy = NfrBudgetBuilder.webVitalsStandard({
    maxInpMs: 150,
    maxTbtMs: 100,
    maxTransferBytes: 150000,
    maxRequests: 2,
    ciTimingMultiplier: 2,
  });

  const localReport = collector.evaluate(snapshot, policy, false);
  const localMetrics = localReport.hardFailures.map((f) => f.metric);
  assert.deepEqual(localMetrics, ['inpMs', 'tbtMs', 'transferBytes', 'requestCount']);

  // In CI (2x timing multiplier), inpMs (185 <= 300) and tbtMs (110 <= 200) pass,
  // while deterministic transferBytes and requestCount still fail!
  const ciReport = collector.evaluate(snapshot, policy, true);
  assert.deepEqual(ciReport.hardFailures.map((f) => f.metric), ['transferBytes', 'requestCount']);
});

test('AccessibilityCollector fallback DOM scan catches labels, names, headings, landmarks, and focusability', async () => {
  const lbl = makeMockElement('label', { for: 'good-email' }, { textContent: 'Email' });
  const goodInput = makeMockElement('input', { id: 'good-email', type: 'email' });
  const badInput = makeMockElement('input', { name: 'secret-code', type: 'text' });
  const badButton = makeMockElement('button', { id: 'icon-only' });
  const goodButton = makeMockElement('button', { 'aria-label': 'Close' });
  const badLink = makeMockElement('a', { href: '/docs' });
  const goodLink = makeMockElement('a', { href: '/home' }, { textContent: 'Home' });
  const badImg = makeMockElement('img', { src: '/hero.png' });
  const hiddenWrap = makeMockElement('div', { hidden: '' });
  const hiddenBtn = makeMockElement('button', { id: 'inside-hidden' }, { parent: hiddenWrap });
  const ariaHiddenWrap = makeMockElement('div', { 'aria-hidden': 'true' });
  const ariaHiddenImg = makeMockElement('img', { id: 'inside-aria-hidden', src: '/x.png' }, { parent: ariaHiddenWrap });
  const h2 = makeMockElement('h2', {}, { textContent: 'Section' });
  const h4 = makeMockElement('h4', {}, { textContent: 'Skipped' });
  const badInteractive = makeMockElement('div', { role: 'button', id: 'fake-btn' });
  const posTab = makeMockElement('span', { tabindex: '3', id: 'bad-tab' });

  const bySelector = {
    img: [badImg, ariaHiddenImg],
    label: [lbl],
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea': [
      goodInput,
      badInput,
    ],
    'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]': [
      badButton,
      goodButton,
      hiddenBtn,
    ],
    'a[href], [role="link"]': [badLink, goodLink],
    'h1, h2, h3, h4, h5, h6, [role="heading"][aria-level]': [h2, h4],
    'main, [role="main"]': [],
    'div, span, li, p, section, article, img': [badInteractive, posTab],
    '[tabindex]': [posTab],
  };

  const mockDocument = {
    documentElement: makeMockElement('html', {}),
    title: '   ',
    querySelector: () => null,
    querySelectorAll: (sel) => bySelector[sel] ?? [],
    getElementById: () => null,
  };

  const mockPage = {
    url: () => 'https://example.test/form',
    evaluate: (fn, arg) => fn(arg),
  };

  const collector = new AccessibilityCollector();
  const report = await withGlobals({ document: mockDocument }, () =>
    collector.audit(mockPage, NfrBudgetBuilder.wcagAAFallbackDom({ allowlistedRuleIds: ['document-title'] }))
  );

  assert.equal(report.engine, 'dom-fallback');
  const blockingIds = new Set(report.blockingViolations.map((v) => v.id));
  const warningIds = new Set(report.warnings.map((v) => v.id));

  assert.equal(blockingIds.has('document-title'), false);
  for (const id of ['html-has-lang', 'image-alt', 'label', 'button-name', 'link-name', 'interactive-focusable', 'tabindex']) {
    assert.ok(blockingIds.has(id), `Expected blocking violation ${id}`);
  }
  assert.equal(report.blockingViolations.find((v) => v.id === 'image-alt')?.nodesCount, 1);
  assert.equal(report.blockingViolations.find((v) => v.id === 'button-name')?.nodesCount, 1);
  for (const id of ['page-has-heading-one', 'heading-order', 'landmark-one-main']) {
    assert.ok(warningIds.has(id), `Expected moderate warning ${id}`);
  }

  // Scoped includeSelector: 'main' when root itself is <main> must not emit landmark-one-main
  const mainRoot = makeMockElement('main', { id: 'app-main' }, {
    querySelectorAll: (sel) => (sel.startsWith('h1') ? [makeMockElement('h1', {}, { textContent: 'Scoped' })] : []),
  });
  const scopedDoc = {
    documentElement: makeMockElement('html', { lang: 'en' }),
    title: 'Scoped Main',
    querySelector: (sel) => (sel === 'main' ? mainRoot : null),
    querySelectorAll: () => [],
    getElementById: () => null,
  };
  const scopedReport = await withGlobals({ document: scopedDoc }, () =>
    collector.audit(mockPage, NfrBudgetBuilder.wcagAAFallbackDom({ includeSelector: 'main' }))
  );
  assert.equal(scopedReport.blockingViolations.length, 0);
  assert.equal(scopedReport.warnings.length, 0);
});

test('SecurityHygieneCollector detects weak CSP and storage JWT/API-key/PII leaks without leaking raw values', async () => {
  const weakCsp = auditCspStrength("default-src * 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'");
  const cspRules = new Set(weakCsp.map((f) => f.rule));
  assert.ok(cspRules.has('csp-unsafe-eval'));
  assert.ok(cspRules.has('csp-unsafe-inline'));
  assert.ok(cspRules.has('csp-wildcard-source'));
  assert.ok(cspRules.has('csp-unsafe-inline-style'));
  assert.equal(auditCspStrength("default-src 'self'; script-src 'self' 'nonce-abc123'").length, 0);

  const synthJwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJ1c2VyMTIzIn0', 'sigPartAbcDef123456'].join('.');
  const synthAws = 'AKIA' + '1234567890ABCDEF';
  const synthSsn = ['123', '45', '6789'].join('-');

  const storageFindings = auditStorageEntries([
    { storage: 'localStorage', key: 'session', value: synthJwt },
    { storage: 'sessionStorage', key: 'cloud_cred', value: synthAws },
    { storage: 'localStorage', key: 'auth_token', value: 'super-secret-value-99' },
    { storage: 'localStorage', key: 'profile', value: `user@example.test ${synthSsn}` },
    { storage: 'localStorage', key: 'theme', value: 'dark' },
  ]);
  const storageRules = new Set(storageFindings.map((f) => f.rule));
  assert.ok(storageRules.has('storage-jwt-leak'));
  assert.ok(storageRules.has('storage-api-key-leak'));
  assert.ok(storageRules.has('storage-sensitive-key'));
  assert.ok(storageRules.has('storage-pii-ssn'));
  assert.ok(storageRules.has('storage-pii-email'));
  for (const f of storageFindings) {
    assert.equal(f.message.includes(synthJwt), false);
    assert.equal(f.message.includes(synthAws), false);
  }

  const makeStore = (obj) => {
    const keys = Object.keys(obj);
    return { length: keys.length, key: (i) => keys[i] ?? null, getItem: (k) => obj[k] ?? null };
  };
  const mockPage = {
    url: () => 'https://app.example.test/dashboard',
    context: () => ({ cookies: async () => [] }),
    evaluate: (fn) => fn(),
  };
  const mockResponse = {
    allHeaders: async () => ({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'content-security-policy': "script-src 'self' 'unsafe-eval'",
      'referrer-policy': 'no-referrer',
      'strict-transport-security': 'max-age=31536000',
    }),
  };

  const collector = new SecurityHygieneCollector();
  const report = await withGlobals(
    {
      document: { querySelectorAll: () => [] },
      window: {
        localStorage: makeStore({ session: synthJwt }),
        sessionStorage: makeStore({}),
      },
    },
    () => collector.audit(mockPage, NfrBudgetBuilder.securityBaseline(), mockResponse)
  );
  assert.ok(report.hardFailures.some((f) => f.category === 'csp' && f.rule === 'csp-unsafe-eval'));
  assert.ok(report.hardFailures.some((f) => f.category === 'storage' && f.rule === 'storage-jwt-leak'));

  const disabledReport = await withGlobals(
    {
      document: { querySelectorAll: () => [] },
      window: { localStorage: makeStore({ session: synthJwt }), sessionStorage: makeStore({}) },
    },
    () =>
      collector.audit(
        mockPage,
        NfrBudgetBuilder.securityBaseline({ checkCspStrength: false, checkStorageSecrets: false }),
        mockResponse
      )
  );
  assert.equal(disabledReport.hardFailures.length, 0);
});

test('LayoutCollector detects horizontal overflow and broken images while respecting tolerances & allowlists', async () => {
  const brokenImg = makeMockElement('img', { src: '/missing.png', alt: 'Banner' }, { complete: true, naturalWidth: 0 });
  const allowedImg = makeMockElement('img', { src: '/pixel.gif' }, { complete: true, naturalWidth: 0 });
  const healthyImg = makeMockElement('img', { src: '/logo.png', alt: 'Logo' }, { complete: true, naturalWidth: 240 });

  const mockDocument = {
    documentElement: { clientWidth: 1280, scrollWidth: 1340 },
    querySelectorAll: (sel) => (sel === 'img' ? [brokenImg, allowedImg, healthyImg] : []),
  };
  const mockPage = { url: () => 'https://example.test/shop', evaluate: (fn) => fn() };

  const collector = new LayoutCollector();
  const report = await withGlobals({ document: mockDocument }, () =>
    collector.audit(mockPage, NfrBudgetBuilder.layout({ allowBrokenImagePatterns: ['pixel\\.gif'] }))
  );

  assert.equal(report.overflowPx, 60);
  assert.equal(report.imagesChecked, 3);
  assert.equal(report.brokenImages.length, 1);
  assert.equal(report.brokenImages[0].src, '/missing.png');
  assert.deepEqual(report.hardFailures.map((f) => f.category), ['horizontal-overflow', 'broken-image']);

  const cleanReport = collector.evaluate(
    { url: 'https://example.test/shop', viewportWidth: 1280, scrollWidth: 1280, imagesChecked: 2, brokenImages: [] },
    NfrBudgetBuilder.layout()
  );
  assert.equal(cleanReport.hardFailures.length, 0);
});

test('attachRuntimeGuard stays passive by default and enforces opt-in strict mode via option or env var', async () => {
  const makeMockPage = () => {
    const handlers = new Map();
    return {
      url: () => 'https://example.test/checkout',
      on: (evt, fn) => handlers.set(evt, fn),
      off: (evt) => handlers.delete(evt),
      emit: (evt, payload) => handlers.get(evt)?.(payload),
    };
  };
  const makeTestInfo = () => {
    const attached = [];
    return { attached, attach: async (name, opts) => { attached.push({ name, opts }); } };
  };

  const prevEnv = process.env.ASQE_STRICT_RUNTIME_GUARD;
  try {
    delete process.env.ASQE_STRICT_RUNTIME_GUARD;
    assert.equal(isStrictRuntimeGuardEnabled(), false);

    // Passive default
    const page1 = makeMockPage();
    const info1 = makeTestInfo();
    const g1 = attachRuntimeGuard(page1);
    page1.emit('pageerror', new Error('Uncaught boom'));
    page1.emit('console', { type: () => 'error', text: () => 'Console boom' });
    page1.emit('response', { status: () => 503, url: () => 'https://example.test/api', request: () => ({ method: () => 'GET' }) });
    assert.equal(g1.strict, false);
    assert.equal(g1.anomalies.length, 3);
    await g1.flush(info1);
    assert.equal(info1.attached.length, 1);
    assert.equal(info1.attached[0].name, 'runtime-anomalies.json');

    // Strict via option
    const page2 = makeMockPage();
    const info2 = makeTestInfo();
    const g2 = attachRuntimeGuard(page2, { failOnRuntimeAnomalies: true });
    page2.emit('pageerror', new Error('Fatal crash'));
    assert.equal(g2.strict, true);
    await assert.rejects(() => g2.flush(info2), /Strict mode detected 1 runtime anomaly/);
    assert.equal(info2.attached.length, 1);

    // Strict via env var (and explicit false override)
    process.env.ASQE_STRICT_RUNTIME_GUARD = '1';
    assert.equal(isStrictRuntimeGuardEnabled(), true);
    assert.equal(isStrictRuntimeGuardEnabled({ failOnRuntimeAnomalies: false }), false);

    const page3 = makeMockPage();
    const info3 = makeTestInfo();
    const g3 = attachRuntimeGuard(page3);
    assert.equal(g3.strict, true);
    await g3.flush(info3); // 0 anomalies -> does not throw
    assert.equal(info3.attached.length, 0);
  } finally {
    if (prevEnv === undefined) delete process.env.ASQE_STRICT_RUNTIME_GUARD;
    else process.env.ASQE_STRICT_RUNTIME_GUARD = prevEnv;
  }
});

test('M2 wiring & audit:solid compliance check', () => {
  const indexSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/shared/nfr/index.ts'), 'utf8');
  assert.match(indexSrc, /export \{ LayoutCollector \} from '\.\/layout\.collector'/);

  const fixtureSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/fixtures/app.fixture.ts'), 'utf8');
  assert.match(fixtureSrc, /layoutCollector:\s*LayoutCollector/);
  assert.match(fixtureSrc, /guard\.assertClean\(\)/);

  const specSrc = fs.readFileSync(path.join(REPO_ROOT, 'tests/nfr-baseline.spec.ts'), 'utf8');
  assert.match(specSrc, /@nfr/);
  assert.match(specSrc, /NfrBudgetBuilder/);

  const out = execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts/audit-solid.mjs')], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.match(out, /PASSED|0 violation|SOLID/i);
});
