/**
 * Live Headed Playwright Passive Observer (`npx cortex learn watch` & `note`).
 * Lets an engineer drive a real browser journey while recording redacted DOM interactions,
 * XHR/fetch shapes, and live annotations without writing raw secrets or PII values.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { assertSafeTargetHttpUrl } from '../../report-cloud.mjs';
import { buildPlaywrightSafetyRouteHandler, loadSafetyPolicy } from './safety-policy.mjs';
import { distillWatchTrace, inferJsonShape, normalizeApiPathPattern } from './watch-distill.mjs';
import {
  assertNoSecretsInText,
  assertSafeWritePath,
  readSafeWorkspaceJson,
  writeSafeWorkspaceFile,
} from './secret-guard.mjs';

export const ACTIVE_WATCH_STATE_REL = '.exploratory/watch-session.json';
const VALID_NOTE_KINDS = new Set(['rule', 'protect', 'quirk', 'safety']);
const STATIC_EXT_RE = /\.(?:js|mjs|css|png|jpe?g|gif|svg|webp|woff2?|ttf|eot|ico|map)(?:$|\?)/i;

const WATCH_INIT_SCRIPT = `(() => {
  if (window.__cortexWatchInstalled) return;
  window.__cortexWatchInstalled = true;
  const emit = (ev) => {
    try {
      if (typeof window.__cortexWatchEvent === 'function') window.__cortexWatchEvent(ev);
    } catch {}
  };
  const labelFor = (el) => {
    if (!el || !el.getAttribute) return '';
    return (
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      (el.labels && el.labels[0] && el.labels[0].innerText) ||
      (el.innerText || '').trim().slice(0, 80) ||
      el.getAttribute('name') ||
      el.id ||
      ''
    ).trim();
  };
  const isSensitive = (el) => {
    const type = (el.getAttribute && el.getAttribute('type')) || '';
    const hint = ((el.name || '') + ' ' + (el.id || '') + ' ' + labelFor(el)).toLowerCase();
    return type === 'password' || /(password|passcode|secret|token|otp|mfa|cvv|ssn|card)/i.test(hint);
  };
  document.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('button,a,[role="button"],[role="link"],input[type="submit"]') : e.target;
    if (!el) return;
    const role = el.getAttribute('role') || (el.tagName === 'A' ? 'link' : 'button');
    emit({
      action: 'click',
      role,
      name: labelFor(el),
      testId: el.getAttribute('data-testid') || el.getAttribute('data-test') || '',
      route: location.pathname + location.hash,
    });
  }, true);
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || !el.tagName) return;
    const tag = el.tagName.toLowerCase();
    if (!['input', 'textarea', 'select'].includes(tag)) return;
    emit({
      action: tag === 'select' ? 'select' : 'fill',
      label: labelFor(el),
      placeholder: (el.getAttribute && el.getAttribute('placeholder')) || '',
      testId: (el.getAttribute && (el.getAttribute('data-testid') || el.getAttribute('data-test'))) || '',
      redacted: isSensitive(el),
      route: location.pathname + location.hash,
    });
  }, true);
})();`;

export function appendWatchNote(rootDir = process.cwd(), { text, kind = 'rule', entity = '', route = '' } = {}) {
  const cleanText = String(text || '').trim();
  if (cleanText.length < 3) {
    throw new Error('Watch note must be at least 3 characters.');
  }
  assertNoSecretsInText(cleanText, 'watch note');
  const cleanKind = VALID_NOTE_KINDS.has(kind) ? kind : 'rule';
  const loaded = readSafeWorkspaceJson(rootDir, ACTIVE_WATCH_STATE_REL);
  if (loaded.parseError) throw new Error(loaded.parseError);

  const sessionDoc = loaded.exists && loaded.data
    ? structuredClone(loaded.data)
    : { active: false, startedAt: new Date().toISOString(), notes: [] };
  if (!Array.isArray(sessionDoc.notes)) sessionDoc.notes = [];

  const note = {
    text: cleanText.slice(0, 350),
    kind: cleanKind,
    ...(entity ? { entity: String(entity).trim() } : {}),
    ...(route ? { route: String(route).trim() } : {}),
    timestamp: new Date().toISOString(),
  };
  sessionDoc.notes.push(note);
  writeSafeWorkspaceFile(rootDir, ACTIVE_WATCH_STATE_REL, `${JSON.stringify(sessionDoc, null, 2)}\n`, ACTIVE_WATCH_STATE_REL);
  return { ok: true, note, totalPendingNotes: sessionDoc.notes.length, path: ACTIVE_WATCH_STATE_REL };
}

function resolveConfinedAuthPath(rootDir, authPath) {
  if (!authPath) return null;
  const norm = String(authPath).replace(/\\/g, '/').replace(/^\.\//, '');
  if (!norm.startsWith('.auth/') || !norm.endsWith('.json') || norm.includes('..')) {
    throw new Error(`Security Error: --auth must point inside '.auth/*.json' (got '${authPath}').`);
  }
  const abs = assertSafeWritePath(rootDir, path.join(rootDir, norm), '--auth');
  if (!fs.existsSync(abs)) throw new Error(`Auth storageState not found: ${norm}`);
  return { relPath: norm, absPath: abs };
}

async function defaultPlaywrightLoader() {
  try {
    return await import('playwright');
  } catch {
    try {
      return await import('@playwright/test');
    } catch {
      throw new Error(
        "Playwright is required for live 'cortex learn watch'. Run 'npm install && npx playwright install chromium', or pass a HAR/trace via 'cortex learn ingest --har <file>'."
      );
    }
  }
}

export async function startWatchSession(
  rootDir = process.cwd(),
  {
    url,
    authPath = '',
    persona = 'standard',
    safetyMode = '',
    enforceSafety = false,
    scenarioId = 'show-me-flow',
    emitTape = false,
    applyOntology = false,
    applyHypotheses = false,
    outPath = '',
    dryRun = false,
    playwrightLoader = null,
  } = {}
) {
  const safeUrl = assertSafeTargetHttpUrl(url || process.env.BASE_URL || '', { label: '--url' });
  const resolvedAuth = resolveConfinedAuthPath(rootDir, authPath);
  const existingWatch = readSafeWorkspaceJson(rootDir, ACTIVE_WATCH_STATE_REL);
  const carryNotes = Array.isArray(existingWatch.data?.notes) ? [...existingWatch.data.notes] : [];

  const trace = {
    baseUrl: new URL(safeUrl).origin,
    persona,
    ...(resolvedAuth ? { storageStatePath: resolvedAuth.relPath } : {}),
    startedAt: new Date().toISOString(),
    routes: [],
    interactions: [{ action: 'goto', route: normalizeApiPathPattern(safeUrl) }],
    apiEvents: [],
    notes: carryNotes,
  };

  if (!dryRun) {
    writeSafeWorkspaceFile(
      rootDir,
      ACTIVE_WATCH_STATE_REL,
      `${JSON.stringify({ active: true, url: safeUrl, startedAt: trace.startedAt, notes: carryNotes }, null, 2)}\n`,
      ACTIVE_WATCH_STATE_REL
    );
  }

  const pw = playwrightLoader ? await playwrightLoader() : await defaultPlaywrightLoader();
  const chromium = pw?.chromium || pw?.default?.chromium;
  if (!chromium || typeof chromium.launch !== 'function') {
    throw new Error('Playwright chromium launcher unavailable.');
  }

  let browser = null;
  let rl = null;
  try {
    browser = await chromium.launch({ headless: false });
    const contextOpts = resolvedAuth ? { storageState: resolvedAuth.absPath } : {};
    const context = await browser.newContext(contextOpts);

    if (enforceSafety) {
      const safetyLoaded = loadSafetyPolicy(rootDir);
      if (safetyLoaded.parseError) throw new Error(safetyLoaded.parseError);
      const policy = safetyLoaded.policy;
      await context.route(
        '**/*',
        buildPlaywrightSafetyRouteHandler(policy, {
          getPageRoute: () => trace.routes[trace.routes.length - 1] || '/',
          cliMode: safetyMode,
        })
      );
    }

    await context.exposeBinding('__cortexWatchEvent', (_src, ev) => {
      if (!ev || typeof ev !== 'object') return;
      if (ev.route && !trace.routes.includes(ev.route)) trace.routes.push(String(ev.route));
      trace.interactions.push({
        action: String(ev.action || 'click'),
        ...(ev.role ? { role: String(ev.role) } : {}),
        ...(ev.name ? { name: String(ev.name).slice(0, 120) } : {}),
        ...(ev.label ? { label: String(ev.label).slice(0, 120) } : {}),
        ...(ev.placeholder ? { placeholder: String(ev.placeholder).slice(0, 120) } : {}),
        ...(ev.testId ? { testId: String(ev.testId).slice(0, 120) } : {}),
        route: String(ev.route || '/'),
      });
    });
    await context.addInitScript(WATCH_INIT_SCRIPT);

    const page = await context.newPage();
    page.on('framenavigated', (frame) => {
      try {
        if (frame === page.mainFrame()) {
          const r = normalizeApiPathPattern(frame.url());
          if (!trace.routes.includes(r)) trace.routes.push(r);
        }
      } catch { /* ignore */ }
    });
    page.on('response', async (res) => {
      try {
        const req = res.request();
        const urlStr = req.url();
        if (STATIC_EXT_RE.test(urlStr)) return;
        const headers = typeof res.headers === 'function' ? res.headers() : {};
        const ct = String(headers['content-type'] || '').toLowerCase();
        const method = String(req.method() || 'GET').toUpperCase();
        const pathPattern = normalizeApiPathPattern(urlStr);
        if (!ct.includes('json') && !pathPattern.startsWith('/api') && method === 'GET') return;

        let responseShape = { properties: [], summary: '', stateHint: null };
        let requestShape = { properties: [], summary: '', stateHint: null };
        if (ct.includes('json') && typeof res.json === 'function') {
          try {
            responseShape = inferJsonShape(await res.json());
          } catch { /* non-JSON body */ }
        }
        if (typeof req.postData === 'function') {
          try {
            const rawReq = req.postData();
            if (rawReq && rawReq.trim().startsWith('{')) requestShape = inferJsonShape(JSON.parse(rawReq));
          } catch { /* non-JSON body */ }
        }
        trace.apiEvents.push({
          method,
          pathPattern,
          status: res.status(),
          route: trace.routes[trace.routes.length - 1] || '/',
          requestShape,
          responseShape,
        });
      } catch { /* ignore response inspection failures */ }
    });

    await page.goto(safeUrl);
    const startRoute = normalizeApiPathPattern(safeUrl);
    if (!trace.routes.includes(startRoute)) trace.routes.push(startRoute);

    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      page.on('close', done);
      browser.on('disconnected', done);
      if (process.stdin.isTTY) {
        rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.on('line', (line) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          if (trimmed === '/done' || trimmed === '/exit' || trimmed === '/quit') {
            done();
          } else {
            trace.notes.push({ text: trimmed.slice(0, 350), route: trace.routes[trace.routes.length - 1] || '/', timestamp: new Date().toISOString() });
          }
        });
      } else {
        setImmediate(done);
      }
    });
  } finally {
    if (rl) rl.close();
    if (browser) {
      try { await browser.close(); } catch { /* already closed */ }
    }
    const postWatch = readSafeWorkspaceJson(rootDir, ACTIVE_WATCH_STATE_REL);
    if (postWatch.exists && Array.isArray(postWatch.data?.notes)) {
      const seen = new Set(trace.notes.map((n) => `${n.timestamp || ''}:${n.text || n}`));
      for (const n of postWatch.data.notes) {
        const key = `${n.timestamp || ''}:${n.text || n}`;
        if (!seen.has(key)) trace.notes.push(n);
      }
    }
    if (!dryRun) {
      try {
        const stateAbs = assertSafeWritePath(rootDir, path.join(rootDir, ACTIVE_WATCH_STATE_REL), ACTIVE_WATCH_STATE_REL);
        if (fs.existsSync(stateAbs)) fs.unlinkSync(stateAbs);
      } catch { /* ignore cleanup error */ }
    }
  }

  const safeSlug = String(scenarioId || 'show-me-flow').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'show-me-flow';
  const traceRel = outPath || `.exploratory/watch-${safeSlug}.json`;
  if (!dryRun) {
    writeSafeWorkspaceFile(rootDir, traceRel, `${JSON.stringify(trace, null, 2)}\n`, traceRel);
  }

  const distilled = distillWatchTrace(rootDir, trace, {
    scenarioId: safeSlug,
    applyOntology,
    applyHypotheses,
    emitTape,
    dryRun,
  });

  return { ok: true, tracePath: traceRel, trace, ...distilled };
}
