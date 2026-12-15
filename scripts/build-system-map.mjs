#!/usr/bin/env node
/**
 * Builds a self-contained, zero-dependency interactive HTML visualization
 * (reports/system-map.html) with a Dual-Persona View:
 *   1. Business Stakeholder Lens (default): 3-level progressive disclosure
 *      (Executive KPIs & Coverage Growth Trend -> Domain/Squad Rollups ->
 *      Plain-English Business Journeys & Live Pass/Fail Health), Light/Dark theme,
 *      and Print/PDF Executive Brief styling.
 *   2. Engineering / Architecture Lens (toggle): Domain-grouped topology,
 *      4-lane UI/Component/API/Assertion sequence inspector, and contract inventory.
 *
 * Also supports `npx cortex map --serve [--port 4321]` for live SSE auto-reload
 * as automation coverage increases.
 *
 * Security: Structural & schema-level data only (never raw tokens, cookies, or PII).
 * Loopback-only binding for `--serve`, strict workspace & symlink confinement.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSystemMapOntologyModel } from './lib/ontology.mjs';
import { buildSystemMapNfrModel, mergeCoverageTelemetry, normalizeNfrAnnotations, normalizeRuntimeAnomalies } from './lib/nfr-map-panel.mjs';
import { renderSystemMapHtml } from './lib/system-map-html.mjs';
import { humanizeTemplateTitle, resolveParameterizedTitles } from './lib/system-map-titles.mjs';

let ROOT = process.cwd();
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_WAVE_SNAPSHOTS = 30;
const MAX_GIT_COMMITS = 10;
const NON_TEST_TAGS = new Set(['@playwright', '@fixtures', '@data', '@pages', '@components', '@contracts', '@domains', '@shared', '@steps', '@seeders', '@api']);

function isWithinDir(targetPath, baseDir) {
  const relPath = path.relative(baseDir, targetPath);
  return relPath === '' || (!relPath.startsWith('..') && !path.isAbsolute(relPath));
}

function assertSafeWorkspacePath(rootDir, targetPath, label = 'output path') {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOut = path.resolve(resolvedRoot, targetPath);
  if (!isWithinDir(resolvedOut, resolvedRoot)) {
    throw new Error(`Security Error: Refusing to write ${label} outside workspace: ${targetPath}`);
  }
  let cur = resolvedOut;
  while (cur !== resolvedRoot) {
    try {
      if (fs.lstatSync(cur).isSymbolicLink()) {
        throw new Error(
          `Security Error: Refusing to access ${label} through symbolic link: ${path.relative(resolvedRoot, cur)}`
        );
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  // Realpath check: the lstat walk above covers existing components, but a
  // symlinked workspace root (or an ancestor swapped after the walk) is only
  // visible after resolution. Resolve the nearest existing ancestor and
  // require it to stay inside the real workspace root.
  try {
    const realRoot = fs.realpathSync(resolvedRoot);
    let nearest = resolvedOut;
    while (!fs.existsSync(nearest) && nearest !== resolvedRoot) nearest = path.dirname(nearest);
    if (!isWithinDir(fs.realpathSync(nearest), realRoot)) {
      throw new Error(`Security Error: Refusing to write ${label} outside workspace (realpath): ${targetPath}`);
    }
  } catch (err) {
    if (err?.message?.startsWith('Security Error:')) throw err;
    // Unresolvable path — the lstat walk above already ran.
  }
  return resolvedOut;
}

function rel(filePath) {
  return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

// A file listed by walkFiles can disappear (or become unreadable) before it
// is read; failing the whole map run on one file is wrong. Returns null and
// warns instead.
function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    console.warn(`⚠️  Skipped unreadable file: ${rel(filePath)}`);
    return null;
  }
}

function walkFiles(dir, extFilter) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(full, extFilter));
    } else if (!extFilter || full.endsWith(extFilter)) {
      try {
        const st = fs.lstatSync(full);
        if (st.isFile() && st.size <= MAX_FILE_BYTES) files.push(full);
      } catch {
        /* skip unreadable */
      }
    }
  }
  return files;
}

function cleanDisplayTitle(rawTitle) {
  return String(rawTitle || '')
    .replace(/\s*\[@[a-z0-9-\s@]+\]/gi, '')
    .replace(/\s*\(Compiled from Session Tape:[^)]+\)/gi, '')
    .replace(/(?:\s+@[a-z0-9-]+)+\s*$/gi, '')
    .trim();
}

function extractTagsFromText(text) {
  return [...new Set([...String(text || '').matchAll(/(?:^|[\s['"`(])(@[a-z0-9-]+)\b/gi)].map((m) => m[1].toLowerCase()))].filter(
    (t) => !NON_TEST_TAGS.has(t)
  );
}

function readDomainMemory() {
  const memPath = path.join(ROOT, '.agents/domain/domain-memory.md');
  if (!fs.existsSync(memPath)) {
    return { appName: 'Unknown App', baseUrl: '', sessionMechanism: '' };
  }
  const content = fs.readFileSync(memPath, 'utf8');
  const appName = content.match(/\*\*Application Name:\*\*\s*(.+)/i)?.[1]?.trim() || 'Target App';
  const baseUrl = content.match(/\*\*Base URL:\*\*\s*`?([^`\n]+)`?/i)?.[1]?.trim() || '';
  const sessionMechanism =
    content.match(/\*\*Session Mechanism:\*\*\s*(.+)/i)?.[1]?.trim() || '';
  return { appName, baseUrl, sessionMechanism };
}

function readShards() {
  const seen = new Set();
  const shardFiles = [
    ...walkFiles(path.join(ROOT, '.agents/domain/shards'), '.md'),
    ...walkFiles(path.join(ROOT, '.agents/domain/domains'), '.md').filter((f) =>
      f.includes(`${path.sep}shards${path.sep}`)
    ),
  ].filter((f) => {
    const resolved = path.resolve(f);
    if (seen.has(resolved)) return false;
    seen.add(resolved);
    return true;
  });

  return shardFiles.map((filePath) => {
    const content = fs.readFileSync(filePath, 'utf8');
    const rawTitle = content.match(/^#\s+(.+)$/m)?.[1]?.trim() || path.basename(filePath, '.md');
    const cleanName = rawTitle
      .replace(/^(?:Domain|Feature|Route)\s+Shard:\s*/i, '')
      .replace(/\s*\((?:`\/[^)]*)\)\s*$/g, '')
      .replace(/`/g, '')
      .trim();
    const squadFromPath = filePath.match(/\.agents[\\/]domain[\\/]domains[\\/]([^\\/]+)[\\/]shards[\\/]/);
    const ownerSquad =
      content.match(/\*\*Owner Squad:\*\*\s*`?([^`|\n]+)`?/i)?.[1]?.trim() ||
      (squadFromPath ? `@org/${squadFromPath[1]}` : '@org/unassigned');
    const lastVerified =
      content.match(/\*\*Last Verified:\*\*\s*`?(\d{4}-\d{2}-\d{2})`?/i)?.[1]?.trim() || null;
    const capRaw = content.match(/\*\*Published Capabilities:\*\*\s*(.+)/i)?.[1] || '';
    const capabilities = capRaw.toLowerCase().includes('none yet')
      ? []
      : capRaw
          .split(',')
          .map((s) => s.trim().replace(/^`|`$/g, ''))
          .filter(Boolean);
    const routes = [...new Set([...content.matchAll(/`(\/[a-zA-Z0-9._:/{}-]*)`/g)].map((m) => m[1]))];
    const relFile = rel(filePath);
    const slug = path.basename(filePath, '.md').toLowerCase();
    return {
      id: relFile,
      slug,
      file: relFile,
      title: rawTitle,
      displayName: cleanName,
      ownerSquad,
      lastVerified,
      capabilities,
      routes,
    };
  });
}

function readTapes() {
  const tapeFiles = walkFiles(path.join(ROOT, '.exploratory/tapes'), '.json');
  const tapes = [];
  for (const filePath of tapeFiles) {
    try {
      const t = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const contracts = (t.networkContracts || []).map((nc) => ({
        method: nc.method || 'GET',
        urlPattern: nc.urlPattern || '',
        expectedStatus: nc.expectedStatus || 200,
        clientCandidate: nc.clientCandidate || null,
        responseSchemaSummary: nc.responseSchemaSummary || '',
      }));

      const stepGroups = [];
      const groupByTitle = new Map();
      for (const s of t.semanticSteps || []) {
        const title = s.businessStep || s.intent || `Step ${s.stepIndex}`;
        if (!groupByTitle.has(title)) {
          const g = {
            title,
            pageRoute: s.pageRoute || '',
            actions: [],
            components: new Set(),
            apis: [],
            outcomes: [],
          };
          groupByTitle.set(title, g);
          stepGroups.push(g);
        }
        const g = groupByTitle.get(title);
        g.actions.push({
          stepIndex: s.stepIndex,
          action: s.action,
          intent: s.intent,
          component: s.componentCandidate,
          inputDataRef: s.inputDataRef || null,
          waitForNetwork: s.waitForNetwork || null,
        });
        if (s.componentCandidate) g.components.add(s.componentCandidate);
        if (typeof s.waitForNetwork === 'string' && s.waitForNetwork.trim()) {
          const waitStr = s.waitForNetwork.trim();
          const waitNeedle = waitStr.replace(/\*/g, '');
          const matched = contracts.filter((c) => {
            if (!c.urlPattern) return false;
            if (c.urlPattern === waitStr) return true;
            const patNeedle = c.urlPattern.replace(/\*/g, '');
            return (
              (waitNeedle.length > 0 && c.urlPattern.includes(waitNeedle)) ||
              (patNeedle.length > 0 && waitStr.includes(patNeedle))
            );
          });
          for (const m of matched) {
            if (!g.apis.some((a) => a.method === m.method && a.urlPattern === m.urlPattern)) {
              g.apis.push(m);
            }
          }
        }
      }

      for (const es of t.expectedStates || []) {
        const title = es.businessStep || 'Verify expected business outcomes';
        if (!groupByTitle.has(title)) {
          const g = {
            title,
            pageRoute: '',
            actions: [],
            components: new Set(),
            apis: [],
            outcomes: [],
          };
          groupByTitle.set(title, g);
          stepGroups.push(g);
        }
        groupByTitle.get(title).outcomes.push({
          description: es.description,
          assertionType: es.assertionType,
          targetComponent: es.targetComponent,
          targetProperty: es.targetProperty,
        });
      }

      const actorRoles = Array.isArray(t.actors)
        ? t.actors.map((a) => a?.role).filter(Boolean)
        : [];
      const personaRole = actorRoles.length > 0 ? actorRoles.join(', ') : t.persona?.role || 'standard';

      tapes.push({
        file: rel(filePath),
        scenarioId: t.scenarioId || path.basename(filePath, '.json'),
        title: t.title || path.basename(filePath, '.json'),
        charter: t.charter || 'happy-path-baseline',
        tags: (t.tags || []).map((tg) => String(tg).toLowerCase()),
        personaRole,
        dataBuilderRef: t.persona?.dataBuilderRef || '',
        networkContracts: contracts,
        businessSteps: stepGroups.map((g) => ({
          title: g.title,
          pageRoute: g.pageRoute,
          actions: g.actions,
          components: [...g.components],
          apis: g.apis,
          outcomes: g.outcomes,
        })),
      });
    } catch {
      /* skip malformed tape */
    }
  }
  return tapes;
}

/**
 * Parses individual `test(...)` cases and nested `test.step(...)` business journeys
 * from `tests/*.spec.ts` without executing user code.
 */
function parseSpecTestBlocks(content) {
  const describeMatch = content.match(/\btest\.describe(?:\.(?:parallel|serial))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/s);
  const describeRaw = describeMatch ? describeMatch[2] : '';
  const describeTitle = cleanDisplayTitle(humanizeTemplateTitle(describeRaw));
  const describeTags = extractTagsFromText(describeRaw);

  const testStartRe = /\btest(?:\.(?:only|skip|fixme))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1\s*,/g;
  const starts = [];
  for (const m of content.matchAll(testStartRe)) {
    const prefix = content.slice(Math.max(0, m.index - 20), m.index);
    if (/\.\s*$/.test(prefix)) continue;
    const isSkipped = /\btest\.(?:skip|fixme)\b/.test(m[0]);
    starts.push({
      index: m.index,
      endOfTitle: m.index + m[0].length,
      rawTitle: m[2].replace(/\s+/g, ' ').trim(),
      isSkipped,
    });
  }

  const parsedCases = [];
  for (let i = 0; i < starts.length; i++) {
    const cur = starts[i];
    const nextIdx = i + 1 < starts.length ? starts[i + 1].index : content.length;
    const slice = content.slice(cur.endOfTitle, nextIdx);

    const detailsTagMatch = slice.match(/^\s*\{\s*tag\s*:\s*(\[[^\]]*\]|['"`][^'"`]+['"`])/s);
    const annotationTags = detailsTagMatch ? extractTagsFromText(detailsTagMatch[1]) : [];

    const fixtureMatch = slice.match(/^\s*(?:\{[^}]*\}\s*,\s*)?async\s*\(\s*\{([^}]*)\}/s);
    const fixtures = fixtureMatch
      ? fixtureMatch[1]
          .split(',')
          .map((s) => s.split(':')[0].trim())
          .filter((s) => s && !['page', 'request', 'context', 'browser'].includes(s))
      : [];

    const steps = [];
    const stepRe = /\btest\.step\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
    for (const sm of slice.matchAll(stepRe)) {
      const stepTitle = humanizeTemplateTitle(sm[2].replace(/\s+/g, ' ').trim());
      if (stepTitle) steps.push(stepTitle);
    }

    const personas = [
      ...new Set(
        [...slice.matchAll(/\bUserBuilder\.([A-Za-z0-9_]+)\s*\(/g)].map((pm) =>
          pm[1]
            .replace(/Persona$|User$/i, '')
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .toLowerCase()
        )
      ),
    ];

    const routes = [
      ...new Set(
        [...slice.matchAll(/toHaveURL\(\s*(?:\/\\\/([a-zA-Z0-9._/-]+)|['"`](\/[a-zA-Z0-9._/-]*))/g)]
          .map((rm) => (rm[1] ? `/${rm[1].replace(/\\\//g, '/')}` : rm[2]))
          .filter(Boolean)
      ),
    ];

    const titleTags = extractTagsFromText(cur.rawTitle);
    const mergedTags = [...new Set([...titleTags, ...annotationTags, ...describeTags])];
    const resolvedTitles = resolveParameterizedTitles(cur.rawTitle, content, cur.index);

    for (const resolvedRaw of resolvedTitles) {
      parsedCases.push({
        rawTitle: resolvedRaw,
        displayTitle: cleanDisplayTitle(resolvedRaw) || resolvedRaw,
        tags: mergedTags,
        steps,
        fixtures,
        personas,
        routes,
        isSkipped: cur.isSkipped,
      });
    }
  }

  return { describeTitle, cases: parsedCases };
}

function readSpecs() {
  const specFiles = walkFiles(path.join(ROOT, 'tests'), '.spec.ts');
  return specFiles
    .map((filePath) => {
      const content = readTextSafe(filePath);
      if (content === null) return null;
      const tags = extractTagsFromText(content);
    const tapeMatch = content.match(/Compiled from Session Tape:\s*([a-z0-9-_]+)/i);
    const { describeTitle, cases } = parseSpecTestBlocks(content);
    const relFile = rel(filePath);
    const stem = path.basename(filePath, '.spec.ts');
    return {
      file: relFile,
      stem,
      describeTitle,
      tags,
      tests: cases.map((c) => c.rawTitle),
      testCases: cases,
      scenarioId: tapeMatch ? tapeMatch[1] : null,
    };
    })
    .filter(Boolean);
}

function readDefects() {
  const defectFiles = walkFiles(path.join(ROOT, 'defects'), '.md').filter(
    (f) => path.basename(f).toLowerCase() !== 'readme.md'
  );
  return defectFiles
    .map((filePath) => {
      const content = readTextSafe(filePath);
      if (content === null) return null;
      const title = content.match(/^#\s+(.+)$/m)?.[1]?.trim() || path.basename(filePath, '.md');
      const severity = content.match(/\*\*Severity:\*\*\s*([^\n]+)/i)?.[1]?.trim() || 'Medium';
      const endpoint = content.match(/\*\*Endpoint:\*\*\s*`?([^`\n]+)`?/i)?.[1]?.trim() || '';
      const route = content.match(/\*\*Route \/ Portal:\*\*\s*([^\n]+)/i)?.[1]?.trim() || '';
      return { file: rel(filePath), title, severity, endpoint, route };
    })
    .filter(Boolean);
}

function readSrcInventory() {
  const srcDir = path.join(ROOT, 'src');
  const tsFiles = walkFiles(srcDir, '.ts');
  const layers = { pages: [], steps: [], components: [], apiClients: [], seeders: [], builders: [] };
  for (const f of tsFiles) {
    const r = rel(f);
    const content = readTextSafe(f);
    if (content === null) continue;
    const classMatch = content.match(/export\s+class\s+([A-Za-z0-9_]+)/);
    const name = classMatch ? classMatch[1] : path.basename(f, '.ts');
    const routes = [...new Set([...content.matchAll(/['"`](\/[a-zA-Z0-9._/-]+)['"`]/g)].map((m) => m[1]))];
    const item = { name, file: r, routes };
    if (r.endsWith('.step.ts') || r.includes('/steps/')) layers.steps.push(item);
    else if (r.endsWith('.page.ts') || r.includes('/pages/')) layers.pages.push(item);
    else if (r.endsWith('.component.ts') || r.includes('/components/')) layers.components.push(item);
    else if (r.endsWith('.client.ts') || r.endsWith('.api.ts') || r.includes('/api/')) layers.apiClients.push(item);
    else if (r.endsWith('.seeder.ts') || r.includes('/seeders/')) layers.seeders.push(item);
    else if (r.endsWith('.builder.ts') || r.includes('/data/')) layers.builders.push(item);
  }
  return layers;
}

function getCoverageStatePath(rootDir) {
  return assertSafeWorkspacePath(rootDir, path.join(rootDir, 'reports', '.coverage-state.json'), 'coverage state');
}

export function readCoverageState(rootDir = process.cwd()) {
  try {
    const statePath = getCoverageStatePath(rootDir);
    if (!fs.existsSync(statePath)) {
      return { lastRun: null, tests: {}, waveSnapshots: [], gitHistoryCache: null, runtimeAnomalies: [], nfrAnnotations: [] };
    }
    const raw = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return {
      lastRun: raw?.lastRun || null,
      tests: raw?.tests && typeof raw.tests === 'object' ? raw.tests : {},
      waveSnapshots: Array.isArray(raw?.waveSnapshots) ? raw.waveSnapshots : [],
      gitHistoryCache: raw?.gitHistoryCache || null,
      runtimeAnomalies: normalizeRuntimeAnomalies(raw?.runtimeAnomalies),
      nfrAnnotations: normalizeNfrAnnotations(raw?.nfrAnnotations),
    };
  } catch {
    return { lastRun: null, tests: {}, waveSnapshots: [], gitHistoryCache: null, runtimeAnomalies: [], nfrAnnotations: [] };
  }
}

export function writeCoverageState(rootDir = process.cwd(), nextState = {}) {
  try {
    const statePath = getCoverageStatePath(rootDir);
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(nextState, null, 2) + '\n', 'utf8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Records Playwright execution results into gitignored `reports/.coverage-state.json`
 * and optionally triggers `buildSystemMap`.
 */
export function recordPlaywrightRunState(
  rootDir = process.cwd(),
  { status = 'passed', durationMs = 0, completedAt = new Date().toISOString(), testResults = [] } = {}
) {
  const existing = readCoverageState(rootDir);
  const mergedTests = { ...existing.tests };
  let passed = 0;
  let failed = 0;
  let skipped = 0;

  for (const tr of testResults) {
    if (!tr || !tr.specFile || !tr.title) continue;
    const normFile = String(tr.specFile).replace(/\\/g, '/');
    const key = `${normFile}::${tr.title}`;
    const normStatus =
      tr.status === 'passed'
        ? 'passed'
        : tr.status === 'skipped'
          ? 'skipped'
          : 'failed';
    if (normStatus === 'passed') passed++;
    else if (normStatus === 'skipped') skipped++;
    else failed++;

    mergedTests[key] = {
      status: normStatus,
      durationMs: Number(tr.durationMs || 0),
      steps: Array.isArray(tr.steps) ? tr.steps.slice(0, 30) : [],
      ranAt: completedAt,
    };
  }

  const telemetry = mergeCoverageTelemetry(existing, testResults);
  const nextState = {
    ...existing,
    lastRun: {
      completedAt,
      status,
      durationMs: Number(durationMs || 0),
      passed,
      failed,
      skipped,
      totalExecuted: passed + failed + skipped,
    },
    tests: mergedTests,
    runtimeAnomalies: telemetry.runtimeAnomalies,
    nfrAnnotations: telemetry.nfrAnnotations,
  };
  writeCoverageState(rootDir, nextState);
  return nextState;
}

/**
 * Computes historical coverage growth from git commits (cached by HEAD SHA)
 * without polluting git or causing cross-squad merge conflicts.
 */
function resolveGitCoverageTrend(rootDir, state) {
  try {
    const topRes = spawnSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 1000,
    });
    if (topRes.status !== 0 || !topRes.stdout.trim()) return [];
    const gitTop = path.resolve(topRes.stdout.trim());
    const subPrefixRaw = path.relative(gitTop, path.resolve(rootDir)).replace(/\\/g, '/');
    if (subPrefixRaw.startsWith('..')) return [];
    const pfx = subPrefixRaw ? `${subPrefixRaw}/` : '';

    const headRes = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 1000,
    });
    if (headRes.status !== 0) return [];
    const headSha = headRes.stdout.trim();
    if (!headSha) return [];

    if (
      state.gitHistoryCache &&
      state.gitHistoryCache.headSha === headSha &&
      Array.isArray(state.gitHistoryCache.points)
    ) {
      return state.gitHistoryCache.points;
    }

    const pathArgs = [`${pfx}tests`, `${pfx}.exploratory/tapes`, `${pfx}.agents/domain`];
    const logRes = spawnSync(
      'git',
      ['log', '--first-parent', `-n`, String(MAX_GIT_COMMITS), '--format=%H|%ct|%s', '--', ...pathArgs],
      { cwd: gitTop, encoding: 'utf8', timeout: 1500 }
    );
    if (logRes.status !== 0 || !logRes.stdout.trim()) return [];

    const commits = logRes.stdout
      .trim()
      .split('\n')
      .map((line) => {
        const [sha, ts, ...subj] = line.split('|');
        return { sha, timestamp: new Date(Number(ts) * 1000).toISOString(), subject: subj.join('|').trim() };
      })
      .filter((c) => /^[0-9a-f]{7,40}$/i.test(c.sha))
      .reverse();

    const points = [];
    for (const c of commits) {
      const treeRes = spawnSync(
        'git',
        ['ls-tree', '-r', '--name-only', c.sha, '--', ...pathArgs],
        { cwd: gitTop, encoding: 'utf8', timeout: 1000 }
      );
      if (treeRes.status !== 0) continue;
      const files = treeRes.stdout.split('\n').filter(Boolean);
      const specFiles = files.filter((f) => f.endsWith('.spec.ts'));
      const tapeFiles = files.filter((f) => f.includes('.exploratory/tapes/') && f.endsWith('.json'));
      const shardFiles = files.filter(
        (f) => f.includes('.agents/domain/') && f.includes('/shards/') && f.endsWith('.md')
      );

      let testCount = specFiles.length;
      if (specFiles.length > 0 && specFiles.length <= 40) {
        const grepRes = spawnSync(
          'git',
          ['grep', '-c', '-E', '\\btest(\\.(only|skip|fixme))?\\s*\\(', c.sha, '--', `${pfx}tests`],
          { cwd: gitTop, encoding: 'utf8', timeout: 1000 }
        );
        if (grepRes.status === 0 && grepRes.stdout.trim()) {
          const sum = grepRes.stdout
            .trim()
            .split('\n')
            .reduce((acc, row) => {
              const cnt = Number(row.split(':').pop());
              return acc + (Number.isFinite(cnt) ? cnt : 0);
            }, 0);
          if (sum > 0) testCount = sum;
        }
      }

      points.push({
        id: c.sha.slice(0, 7),
        label: c.sha.slice(0, 7),
        note: c.subject.slice(0, 60),
        timestamp: c.timestamp,
        source: 'git',
        automatedScenarios: testCount,
        tapeCount: tapeFiles.length,
        totalShards: shardFiles.length,
      });
    }

    state.gitHistoryCache = { headSha, points };
    return points;
  } catch {
    return [];
  }
}

function tokenizeKeywords(str) {
  const STOP = new Set([
    'domain', 'feature', 'route', 'shard', 'portal', 'commercial', 'enterprise', 'flow', 'wave',
    'test', 'spec', 'page', 'step', 'the', 'and', 'for', 'with', 'from', 'org', 'core', 'unassigned',
  ]);
  return String(str || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOP.has(w));
}

function matchShardsForScenario({ routes = [], textBlob = '', scenarioId = '' }, shards) {
  const lowerRoutes = routes.map((r) => String(r).toLowerCase()).filter(Boolean);
  const lowerBlob = String(textBlob || '').toLowerCase();
  const lowerId = String(scenarioId || '').toLowerCase();

  const scored = [];
  for (const sh of shards) {
    let score = 0;
    const shRoutes = (sh.routes || []).map((r) => String(r).toLowerCase());
    for (const tr of lowerRoutes) {
      for (const sr of shRoutes) {
        if (sr === '/' || tr === '/') {
          if (sr === tr) score += 3;
        } else if (sr === '/login' || tr === '/login') {
          if (sr === tr) score += 2;
        } else if (tr === sr) {
          score += 12;
        } else if (tr.includes(sr) || sr.includes(tr)) {
          score += 8;
        }
      }
    }
    for (const cap of sh.capabilities) {
      if (cap && lowerBlob.includes(cap.toLowerCase())) score += 9;
    }
    const slugWords = tokenizeKeywords(sh.slug);
    for (const sw of slugWords) {
      if (lowerId.includes(sw)) score += 7;
      else if (lowerBlob.includes(sw)) score += 3;
    }
    const titleWords = tokenizeKeywords(sh.displayName);
    for (const tw of titleWords) {
      if (lowerId.includes(tw)) score += 4;
      else if (lowerBlob.includes(tw)) score += 1;
    }
    if (score > 0) {
      scored.push({ shard: sh, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.shard);
}

function computeMaturityStage({ env, shards, tapes, automatedScenarios, rootDir }) {
  const hasCi =
    fs.existsSync(path.join(rootDir, '.github/workflows/playwright-ci.yml')) ||
    fs.existsSync(path.join(rootDir, '.azure-pipelines/playwright-ci.yml'));
  const hasRealUrl =
    Boolean(env.baseUrl) &&
    !env.baseUrl.includes('localhost:3000') &&
    !env.baseUrl.includes('your-app-url');

  if (!hasRealUrl && shards.length === 0 && tapes.length === 0 && automatedScenarios.length === 0) {
    return { stage: 0, name: 'Environment Onboarding' };
  }
  if (automatedScenarios.length === 0 && tapes.length === 0) {
    return { stage: 1, name: 'Live Discovery' };
  }
  if (automatedScenarios.length === 0 && tapes.length > 0) {
    return { stage: 2, name: 'Architecture Compilation' };
  }
  if (automatedScenarios.length > 0 && !hasCi) {
    return { stage: 3, name: 'Automated Verification' };
  }
  return { stage: 4, name: 'CI Governed' };
}

export function collectSystemKnowledge(rootDir = process.cwd(), { persistWaveSnapshot = false } = {}) {
  ROOT = path.resolve(rootDir);
  const env = readDomainMemory();
  const shards = readShards();
  const tapes = readTapes();
  const specs = readSpecs();
  const defects = readDefects();
  const src = readSrcInventory();
  const state = readCoverageState(ROOT);

  // Map page fixture camelCase names (e.g. billingPortalPage) -> discovered routes in Page Objects
  const pageRouteByFixture = new Map();
  for (const p of src.pages) {
    const camel = p.name.charAt(0).toLowerCase() + p.name.slice(1);
    pageRouteByFixture.set(camel, p.routes || []);
  }

  const tapeById = new Map(tapes.map((t) => [t.scenarioId, t]));
  const tapeByStem = new Map(tapes.map((t) => [path.basename(t.file, '.json'), t]));
  const compiledTapeIds = new Set();

  // Build unified Business Scenarios (Automated specs + Explored-only tapes)
  const scenarios = [];
  for (const sp of specs) {
    const linkedTape =
      (sp.scenarioId && tapeById.get(sp.scenarioId)) ||
      tapeById.get(sp.stem) ||
      tapeByStem.get(sp.stem) ||
      tapes.find((t) => sp.stem.includes(t.scenarioId) || t.scenarioId.includes(sp.stem)) ||
      null;

    if (linkedTape) compiledTapeIds.add(linkedTape.scenarioId);

    const casesToRender =
      sp.testCases.length > 0
        ? sp.testCases
        : [
            {
              rawTitle: sp.describeTitle || sp.stem,
              displayTitle: sp.describeTitle || sp.stem,
              tags: sp.tags,
              steps: [],
              fixtures: [],
              personas: [],
              routes: [],
              isSkipped: false,
            },
          ];

    for (let idx = 0; idx < casesToRender.length; idx++) {
      const tc = casesToRender[idx];
      const fixtureRoutes = tc.fixtures.flatMap((fx) => pageRouteByFixture.get(fx) || []);
      const tapeRoutes = linkedTape
        ? linkedTape.businessSteps.map((bs) => bs.pageRoute).filter(Boolean)
        : [];
      const candidateRoutes = [...new Set([...tc.routes, ...fixtureRoutes, ...tapeRoutes])];

      const execRecord = state.tests[`${sp.file}::${tc.rawTitle}`] || null;
      const stepTitles =
        tc.steps.length > 0
          ? tc.steps
          : execRecord?.steps?.length > 0
            ? execRecord.steps
            : linkedTape && sp.testCases.length === 1
              ? linkedTape.businessSteps.map((bs) => bs.title)
              : [];

      const matchedShards = matchShardsForScenario(
        {
          routes: candidateRoutes,
          textBlob: `${sp.file} ${sp.describeTitle} ${tc.displayTitle} ${tc.fixtures.join(' ')} ${stepTitles.join(' ')}`,
          scenarioId: linkedTape?.scenarioId || sp.stem,
        },
        shards
      );

      const primaryShard = matchedShards[0] || null;
      const domainKey = primaryShard ? primaryShard.id : '__general__';
      const executionStatus = execRecord
        ? execRecord.status
        : tc.isSkipped
          ? 'skipped'
          : 'not-run';

      scenarios.push({
        id: `${sp.file}#${idx + 1}`,
        lifecycle: 'automated',
        executionStatus,
        durationMs: execRecord?.durationMs ?? null,
        ranAt: execRecord?.ranAt ?? null,
        title: tc.displayTitle,
        suiteTitle: sp.describeTitle || '',
        specFile: sp.file,
        tapeId: linkedTape?.scenarioId || null,
        tags: tc.tags,
        isP0: tc.tags.includes('@p0'),
        isSmoke: tc.tags.includes('@smoke') || tc.tags.includes('@p0'),
        persona:
          tc.personas.length > 0
            ? tc.personas.join(' → ')
            : linkedTape?.personaRole || 'standard',
        routes: candidateRoutes,
        steps: stepTitles,
        domainKey,
        matchedShardIds: matchedShards.map((s) => s.id),
      });
    }
  }

  for (const t of tapes) {
    if (compiledTapeIds.has(t.scenarioId)) continue;
    const tapeRoutes = t.businessSteps.map((bs) => bs.pageRoute).filter(Boolean);
    const matchedShards = matchShardsForScenario(
      {
        routes: tapeRoutes,
        textBlob: `${t.title} ${t.scenarioId} ${t.businessSteps.map((b) => b.title).join(' ')}`,
        scenarioId: t.scenarioId,
      },
      shards
    );
    const primaryShard = matchedShards[0] || null;
    scenarios.push({
      id: `tape:${t.scenarioId}`,
      lifecycle: 'explored-only',
      executionStatus: 'not-automated',
      durationMs: null,
      ranAt: null,
      title: cleanDisplayTitle(t.title) || t.title,
      suiteTitle: 'Exploratory Session Tape (Pending Compilation)',
      specFile: null,
      tapeId: t.scenarioId,
      tags: t.tags,
      isP0: t.tags.includes('@p0'),
      isSmoke: t.tags.includes('@smoke') || t.tags.includes('@p0'),
      persona: t.personaRole,
      routes: [...new Set(tapeRoutes)],
      steps: t.businessSteps.map((bs) => bs.title),
      domainKey: primaryShard ? primaryShard.id : '__general__',
      matchedShardIds: matchedShards.map((s) => s.id),
    });
  }

  // Compute shard coverage using both specs and tapes
  const shardCoverage = shards.map((sh) => {
    const linkedScenarios = scenarios.filter((sc) => sc.matchedShardIds.includes(sh.id));
    const automatedForShard = linkedScenarios.filter((sc) => sc.lifecycle === 'automated');
    const exploredForShard = linkedScenarios.filter((sc) => sc.lifecycle === 'explored-only');

    // Backward-compatible scenarios array (tape IDs + spec stems)
    const matchedTapeIds = [
      ...new Set(
        linkedScenarios.map((sc) => sc.tapeId || (sc.specFile ? path.basename(sc.specFile, '.spec.ts') : sc.id))
      ),
    ];
    const isCovered = automatedForShard.length > 0;
    return {
      ...sh,
      isCovered,
      automatedCount: automatedForShard.length,
      exploredCount: exploredForShard.length,
      p0Count: automatedForShard.filter((s) => s.isP0).length,
      failedCount: automatedForShard.filter((s) => s.executionStatus === 'failed').length,
      scenarios: matchedTapeIds,
    };
  });

  // Deduplicate API endpoints across tapes
  const apiMap = new Map();
  for (const t of tapes) {
    for (const nc of t.networkContracts) {
      const key = `${nc.method} ${nc.urlPattern}`;
      if (!apiMap.has(key)) {
        apiMap.set(key, {
          ...nc,
          scenarios: [t.scenarioId],
        });
      } else if (!apiMap.get(key).scenarios.includes(t.scenarioId)) {
        apiMap.get(key).scenarios.push(t.scenarioId);
      }
    }
  }
  const apis = [...apiMap.values()];

  // Build Business Domain Rollup Cards — partition scenarios by primary domainKey so counts never double-count across cards
  const domains = shardCoverage.map((sh) => {
    const domScenarios = scenarios.filter((sc) => sc.domainKey === sh.id);
    const sharedAutomated = scenarios.filter(
      (sc) => sc.domainKey !== sh.id && sc.lifecycle === 'automated' && sc.matchedShardIds.includes(sh.id)
    );
    const domDefects = defects.filter((d) => {
      const dRoute = d.route.toLowerCase();
      return (
        (dRoute && sh.routes.some((sr) => dRoute.includes(sr.toLowerCase()))) ||
        d.title.toLowerCase().includes(sh.slug)
      );
    });
    const kwList = tokenizeKeywords(`${sh.slug} ${sh.displayName}`);
    const matchArtifact = (item) =>
      (item.routes || []).some((r) => sh.routes.includes(r)) ||
      kwList.some((kw) => item.file.toLowerCase().includes(kw) || item.name.toLowerCase().includes(kw));

    const automated = domScenarios.filter((s) => s.lifecycle === 'automated');
    const explored = domScenarios.filter((s) => s.lifecycle === 'explored-only');
    const passed = automated.filter((s) => s.executionStatus === 'passed').length;
    const failed = automated.filter((s) => s.executionStatus === 'failed').length;
    const stepCount = automated.reduce((sum, s) => sum + s.steps.length, 0);

    let health = 'gap';
    if (failed > 0 || domDefects.length > 0) health = 'attention';
    else if (automated.length > 0 || sharedAutomated.length > 0) health = 'healthy';
    else if (explored.length > 0) health = 'explored';

    return {
      id: sh.id,
      title: sh.displayName,
      ownerSquad: sh.ownerSquad,
      routes: sh.routes,
      capabilities: sh.capabilities,
      lastVerified: sh.lastVerified,
      isCovered: sh.isCovered,
      health,
      automatedCount: automated.length,
      sharedAutomatedCount: sharedAutomated.length,
      sharedTitles: sharedAutomated.slice(0, 3).map((s) => s.title),
      exploredCount: explored.length,
      p0Count: automated.filter((s) => s.isP0).length,
      smokeCount: automated.filter((s) => s.isSmoke).length,
      passedCount: passed,
      failedCount: failed,
      stepCount,
      defectCount: domDefects.length,
      scenarioIds: domScenarios.map((s) => s.id),
      engineering: {
        pages: src.pages.filter(matchArtifact).map((x) => x.name),
        steps: src.steps.filter(matchArtifact).map((x) => x.name),
        components: src.components.filter(matchArtifact).map((x) => x.name),
        seeders: src.seeders.filter(matchArtifact).map((x) => x.name),
        apis: apis
          .filter((a) => kwList.some((kw) => a.urlPattern.toLowerCase().includes(kw)))
          .map((a) => `${a.method} ${a.urlPattern}`),
      },
    };
  });

  const unmatchedScenarios = scenarios.filter((sc) => sc.matchedShardIds.length === 0);
  if (unmatchedScenarios.length > 0) {
    const automated = unmatchedScenarios.filter((s) => s.lifecycle === 'automated');
    const explored = unmatchedScenarios.filter((s) => s.lifecycle === 'explored-only');
    const failed = automated.filter((s) => s.executionStatus === 'failed').length;
    domains.push({
      id: '__general__',
      title: shards.length > 0 ? 'Cross-Domain & End-to-End Lifecycles' : `${env.appName} Core Journeys`,
      ownerSquad: '@org/e2e-lifecycle',
      routes: [...new Set(unmatchedScenarios.flatMap((s) => s.routes))].slice(0, 6),
      capabilities: [],
      lastVerified: null,
      isCovered: automated.length > 0,
      health: failed > 0 ? 'attention' : automated.length > 0 ? 'healthy' : 'explored',
      automatedCount: automated.length,
      exploredCount: explored.length,
      p0Count: automated.filter((s) => s.isP0).length,
      smokeCount: automated.filter((s) => s.isSmoke).length,
      passedCount: automated.filter((s) => s.executionStatus === 'passed').length,
      failedCount: failed,
      stepCount: automated.reduce((sum, s) => sum + s.steps.length, 0),
      defectCount: 0,
      scenarioIds: unmatchedScenarios.map((s) => s.id),
      engineering: {
        pages: src.pages.map((x) => x.name),
        steps: src.steps.map((x) => x.name),
        components: src.components.map((x) => x.name),
        seeders: src.seeders.map((x) => x.name),
        apis: apis.map((a) => `${a.method} ${a.urlPattern}`),
      },
    });
  }

  // Executive KPIs & Risk Attention Items
  const automatedScenarios = scenarios.filter((s) => s.lifecycle === 'automated');
  const exploredOnlyScenarios = scenarios.filter((s) => s.lifecycle === 'explored-only');
  const coveredShards = shardCoverage.filter((s) => s.isCovered).length;
  const totalShards = shardCoverage.length;
  const domainCoveragePct =
    totalShards > 0
      ? Math.round((coveredShards / totalShards) * 100)
      : automatedScenarios.length > 0
        ? 100
        : 0;

  const passedScenarios = automatedScenarios.filter((s) => s.executionStatus === 'passed').length;
  const failedScenarios = automatedScenarios.filter((s) => s.executionStatus === 'failed').length;
  const executedScenarios = passedScenarios + failedScenarios;
  const passRatePct = executedScenarios > 0 ? Math.round((passedScenarios / executedScenarios) * 100) : null;
  const totalBusinessSteps = automatedScenarios.reduce((sum, s) => sum + s.steps.length, 0);
  const maturity = computeMaturityStage({ env, shards: shardCoverage, tapes, automatedScenarios, rootDir: ROOT });

  const attentionItems = [];
  if (failedScenarios > 0) {
    attentionItems.push({
      level: 'high',
      text: `${failedScenarios} automated scenario(s) failed in the latest test run`,
      filter: 'attention',
    });
  }
  if (defects.length > 0) {
    attentionItems.push({
      level: 'high',
      text: `${defects.length} open product defect(s) documented in defects/`,
      filter: 'attention',
    });
  }
  const uncoveredCount = totalShards - coveredShards;
  if (uncoveredCount > 0) {
    attentionItems.push({
      level: 'medium',
      text: `${uncoveredCount} business domain shard(s) have no automated scenarios yet`,
      filter: 'attention',
    });
  }
  if (exploredOnlyScenarios.length > 0) {
    attentionItems.push({
      level: 'info',
      text: `${exploredOnlyScenarios.length} explored journey(s) ready to compile into automated specs`,
      filter: 'explored',
    });
  }

  // Hybrid Coverage Trend (git milestones + uncommitted wave snapshots)
  const gitPoints = resolveGitCoverageTrend(ROOT, state);
  const nowIso = new Date().toISOString();
  const currentSnap = {
    id: 'current',
    label: 'Now',
    note: 'Current workspace coverage',
    timestamp: nowIso,
    source: 'live',
    automatedScenarios: automatedScenarios.length,
    exploredOnlyScenarios: exploredOnlyScenarios.length,
    coveredShards,
    totalShards,
    coveragePct: domainCoveragePct,
  };

  if (persistWaveSnapshot) {
    const prevWave = state.waveSnapshots[state.waveSnapshots.length - 1];
    const changed =
      !prevWave ||
      prevWave.automatedScenarios !== currentSnap.automatedScenarios ||
      prevWave.coveredShards !== currentSnap.coveredShards ||
      prevWave.totalShards !== currentSnap.totalShards ||
      prevWave.exploredOnlyScenarios !== currentSnap.exploredOnlyScenarios;
    if (changed) {
      state.waveSnapshots = [
        ...state.waveSnapshots.slice(-(MAX_WAVE_SNAPSHOTS - 1)),
        {
          ...currentSnap,
          id: `wave-${state.waveSnapshots.length + 1}`,
          label: `Wave ${state.waveSnapshots.length + 1}`,
        },
      ];
    }
    writeCoverageState(ROOT, state);
  }

  const combinedTrend = [];
  const pushDeduped = (pt) => {
    const last = combinedTrend[combinedTrend.length - 1];
    const sameCov =
      last?.coveredShards == null ||
      pt?.coveredShards == null ||
      last.coveredShards === pt.coveredShards;
    if (
      last &&
      last.automatedScenarios === pt.automatedScenarios &&
      (last.totalShards ?? 0) === (pt.totalShards ?? 0) &&
      sameCov
    ) {
      return;
    }
    combinedTrend.push(pt);
  };
  for (const gp of gitPoints) pushDeduped(gp);
  for (const wp of state.waveSnapshots) pushDeduped(wp);
  pushDeduped(currentSnap);

  const baselinePoint = combinedTrend[0] || currentSnap;
  const scenarioDelta = currentSnap.automatedScenarios - (baselinePoint.automatedScenarios || 0);

  return {
    generatedAt: nowIso,
    env,
    executive: {
      domainCoveragePct,
      coveredShards,
      totalShards,
      automatedScenarios: automatedScenarios.length,
      exploredOnlyScenarios: exploredOnlyScenarios.length,
      totalBusinessSteps,
      p0Scenarios: automatedScenarios.filter((s) => s.isP0).length,
      smokeScenarios: automatedScenarios.filter((s) => s.isSmoke).length,
      executedScenarios,
      passedScenarios,
      failedScenarios,
      passRatePct,
      lastRunAt: state.lastRun?.completedAt || null,
      openDefects: defects.length,
      maturity,
      attentionItems,
      scenarioDelta,
    },
    trend: combinedTrend.slice(-12),
    domains, scenarios, shards: shardCoverage, tapes, specs, defects, src, apis,
    ontology: buildSystemMapOntologyModel(ROOT),
    nfrHealth: buildSystemMapNfrModel(state, specs),
  };
}

function renderHtml(model, opts = {}) {
  return renderSystemMapHtml(model, opts);
}

export function buildSystemMap({
  rootDir = process.cwd(),
  outPath = path.join(rootDir, 'reports', 'system-map.html'),
  quiet = false,
  jsonOnly = false,
  persistWaveSnapshot = true,
} = {}) {
  ROOT = path.resolve(rootDir);
  const resolvedRoot = ROOT;
  const resolvedOut = assertSafeWorkspacePath(resolvedRoot, outPath, 'system map');

  const model = collectSystemKnowledge(resolvedRoot, { persistWaveSnapshot: !jsonOnly && persistWaveSnapshot });
  if (jsonOnly) {
    if (!quiet) console.log(JSON.stringify(model, null, 2));
    return { model, outPath: resolvedOut };
  }
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, renderHtml(model, { liveReload: false }), 'utf8');
  if (!quiet) {
    console.log(
      `🗺️  Generated Stakeholder & System Map -> ${rel(resolvedOut)} (${model.executive.domainCoveragePct}% domain coverage, ${model.executive.automatedScenarios} automated journey(s), ${model.shards.length} shard(s), ${model.defects.length} defect(s)).`
    );
  }
  return { model, outPath: resolvedOut };
}

/**
 * Starts a loopback-only live-reload HTTP server (`npx cortex map --serve`)
 * that regenerates `reports/system-map.html` and notifies connected browsers via SSE
 * whenever automation coverage or test execution state updates.
 */
export function serveSystemMap({
  rootDir = process.cwd(),
  outPath = path.join(rootDir, 'reports', 'system-map.html'),
  port = 4321,
} = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const safePort = Number(port);
  if (!Number.isInteger(safePort) || safePort < 1024 || safePort > 65535) {
    throw new Error(`Invalid --port '${port}'. Must be an integer between 1024 and 65535.`);
  }

  let latestModel = buildSystemMap({ rootDir: resolvedRoot, outPath, quiet: true }).model;
  const clients = new Set();

  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    if (reqUrl === '/__asqe_events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (reqUrl === '/api/model.json') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(latestModel));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderHtml(latestModel, { liveReload: true }));
  });

  const watchTargets = ['tests', '.exploratory/tapes', '.agents/domain', 'defects', 'src', 'reports'];
  let debounceTimer = null;
  const watchers = [];
  const scheduleRefresh = (changedFile = '') => {
    if (changedFile && changedFile.endsWith('system-map.html')) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      try {
        latestModel = buildSystemMap({ rootDir: resolvedRoot, outPath, quiet: true }).model;
        for (const client of clients) {
          client.write('data: refresh\n\n');
        }
      } catch {
        /* ignore transient partial-write errors */
      }
    }, 250);
  };

  for (const relDir of watchTargets) {
    const fullDir = path.join(resolvedRoot, relDir);
    if (!fs.existsSync(fullDir)) continue;
    try {
      watchers.push(
        fs.watch(fullDir, { recursive: true }, (_event, filename) => {
          scheduleRefresh(String(filename || ''));
        })
      );
    } catch {
      /* recursive fs.watch fallback ignored if unsupported */
    }
  }

  server.listen(safePort, '127.0.0.1', () => {
    console.log(
      `🟢 Live Stakeholder Coverage Map running at http://127.0.0.1:${safePort} (auto-refreshing on coverage & test updates)`
    );
  });

  const shutdown = () => {
    clearTimeout(debounceTimer);
    for (const w of watchers) {
      try {
        w.close();
      } catch {}
    }
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: cortex map [--out <path>] [--json] [--serve [--port 4321]]`);
    process.exit(0);
  }
  const outEq = args.find((a) => a.startsWith('--out='));
  const outIdx = args.indexOf('--out');
  const outPath = outEq
    ? outEq.slice('--out='.length)
    : outIdx !== -1 && args[outIdx + 1]
      ? args[outIdx + 1]
      : path.join(process.cwd(), 'reports', 'system-map.html');
  const portEq = args.find((a) => a.startsWith('--port='));
  const portIdx = args.indexOf('--port');
  const port = portEq
    ? Number(portEq.slice('--port='.length))
    : portIdx !== -1 && args[portIdx + 1]
      ? Number(args[portIdx + 1])
      : 4321;

  if (args.includes('--serve')) {
    serveSystemMap({ rootDir: process.cwd(), outPath, port });
  } else {
    const jsonOnly = args.includes('--json');
    buildSystemMap({ rootDir: process.cwd(), outPath, jsonOnly });
  }
}
