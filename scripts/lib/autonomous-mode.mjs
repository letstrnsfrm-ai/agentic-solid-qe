import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  detectOptionNfrDimension,
  evaluateNfrObjectiveComplete,
  pickUnquarantinedNfrShardPivot,
  scoreGateOptionForFocus,
} from './nfr-orchestration.mjs';

export const AUTONOMOUS_SESSION_REL_PATH = '.agents/domain/autonomous-session.json';
export const AUTONOMOUS_LEDGER_REL_PATH = '.agents/domain/autonomous-decisions.md';
export const VALID_FOCUS_MODES = ['full', 'baseline', 'regression', 'nfr', 'migrate', 'heal'];
export const DEFAULT_CHECKIN_INTERVAL_MS = 60 * 60 * 1000; // 1h
export const MIN_INTERVAL_MS = 1000; // 1s (supports fast tests & custom intervals)
export const MAX_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h
export const DEFAULT_MAX_CYCLES = 100;
export const DEFAULT_MAX_CONSECUTIVE_SHARD_FAILURES = 3;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'our', 'all', 'test',
  'tests', 'testing', 'spec', 'specs', 'flow', 'flows', 'page', 'pages', 'route', 'routes',
  'ensure', 'verify', 'check', 'make', 'sure', 'goal', 'objective', 'objectives', 'auto',
]);

/**
 * Resolve a path safely inside `rootDir` (blocks traversal and symlinks).
 */
function resolveSafeInRoot(rootDir, relPath) {
  const resolvedRoot = path.resolve(rootDir);
  const full = path.resolve(resolvedRoot, relPath);
  const rel = path.relative(resolvedRoot, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Unsafe path outside workspace root: ${relPath}`);
  }
  let cur = full;
  while (cur !== resolvedRoot) {
    try {
      if (fs.lstatSync(cur).isSymbolicLink()) {
        throw new Error(`Refusing to follow symlink at: ${path.relative(resolvedRoot, cur)}`);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (fs.existsSync(resolvedRoot)) {
    const realRoot = fs.realpathSync(resolvedRoot);
    let existing = full;
    while (!fs.existsSync(existing) && existing !== resolvedRoot) {
      const parent = path.dirname(existing);
      if (parent === existing) break;
      existing = parent;
    }
    const realExisting = fs.realpathSync(existing);
    const realRel = path.relative(realRoot, realExisting);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error(`Unsafe realpath outside workspace root: ${relPath}`);
    }
  }
  return full;
}

/**
 * Parse human duration strings like `30m`, `1h`, `2h`, `1.5h`, `90min`, `45s`, or plain minutes `30`.
 */
export function parseDurationMs(raw, { defaultMs = DEFAULT_CHECKIN_INTERVAL_MS, allowNull = false } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return allowNull ? null : defaultMs;
  }
  const str = String(raw).trim().toLowerCase();
  const match = str.match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)?$/);
  if (!match) {
    throw new Error(
      `Invalid duration '${raw}'. Use formats like '30m', '1h', '2h', '90m', or '45s'.`
    );
  }
  const value = Number(match[1]);
  const unit = match[2] || 'm';
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Duration must be a positive number: '${raw}'.`);
  }
  let ms;
  if (unit === 'ms') ms = value;
  else if (unit.startsWith('s')) ms = value * 1000;
  else if (unit.startsWith('h')) ms = value * 60 * 60 * 1000;
  else ms = value * 60 * 1000;

  ms = Math.round(ms);
  if (ms < MIN_INTERVAL_MS || ms > MAX_INTERVAL_MS) {
    throw new Error(
      `Duration '${raw}' (${ms}ms) out of allowed bounds (${MIN_INTERVAL_MS}ms..${MAX_INTERVAL_MS}ms).`
    );
  }
  return ms;
}

/**
 * Format milliseconds into a concise human string (`30m`, `1h`, `1h 30m`, `45s`).
 */
export function formatDurationHuman(ms) {
  const safe = Math.max(0, Math.round(Number(ms) || 0));
  if (safe < 60_000) {
    return `${Math.max(1, Math.round(safe / 1000))}s`;
  }
  const totalMins = Math.round(safe / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function normalizeFocus(raw) {
  const f = String(raw || 'full').trim().toLowerCase();
  if (!VALID_FOCUS_MODES.includes(f)) {
    throw new Error(`Invalid --focus '${raw}'. Expected one of: ${VALID_FOCUS_MODES.join(', ')}.`);
  }
  return f;
}

export function normalizeRoutes(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(',');
  return items
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .slice(0, 25);
}

export function loadAutonomousSession(rootDir = process.cwd()) {
  const sessionPath = resolveSafeInRoot(rootDir, AUTONOMOUS_SESSION_REL_PATH);
  if (!fs.existsSync(sessionPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse ${AUTONOMOUS_SESSION_REL_PATH}: ${err.message}`);
  }
}

function sanitizeLedgerInline(val, maxLen = 300) {
  return String(val ?? '')
    .replace(/[\u202A-\u202E\u2066-\u2069\x00-\x1F\x7F]/g, ' ')
    .replace(/`/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function saveAutonomousSession(rootDir = process.cwd(), session) {
  const sessionPath = resolveSafeInRoot(rootDir, AUTONOMOUS_SESSION_REL_PATH);
  fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
  session.updatedAt = new Date().toISOString();
  fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2) + '\n', {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    fs.chmodSync(sessionPath, 0o600);
  } catch {}
  return sessionPath;
}

function appendLedgerMarkdown(rootDir, block) {
  const ledgerPath = resolveSafeInRoot(rootDir, AUTONOMOUS_LEDGER_REL_PATH);
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const existing = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, 'utf8') : '';
  const sep = existing && !existing.endsWith('\n\n') ? (existing.endsWith('\n') ? '\n' : '\n\n') : '';
  fs.writeFileSync(ledgerPath, existing + sep + block.trimEnd() + '\n', {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    fs.chmodSync(ledgerPath, 0o600);
  } catch {}
  return ledgerPath;
}

/**
 * Initialize a new Fully Autonomous session with locked user objectives and check-in schedule.
 */
export function startAutonomousSession(
  rootDir = process.cwd(),
  {
    goal = 'Achieve verified SOLID automation coverage across target application shards',
    focus = 'full',
    interval = '1h',
    routes = [],
    squad = null,
    targetStage = 4,
    targetSpecs = null,
    maxRuntime = null,
    maxCycles = DEFAULT_MAX_CYCLES,
    baselineSnapshot = null,
    nowMs = Date.now(),
  } = {}
) {
  const normalizedFocus = normalizeFocus(focus);
  const intervalMs = parseDurationMs(interval, { defaultMs: DEFAULT_CHECKIN_INTERVAL_MS });
  const maxRuntimeMs = parseDurationMs(maxRuntime, { allowNull: true });
  const normalizedRoutes = normalizeRoutes(routes);
  const safeMaxCycles = Math.max(1, Math.min(500, Math.floor(Number(maxCycles) || DEFAULT_MAX_CYCLES)));
  const safeTargetSpecs = (() => {
    if (targetSpecs === null || targetSpecs === undefined || String(targetSpecs).trim() === '') return null;
    const n = Number(targetSpecs);
    if (!Number.isFinite(n) || n < 1) {
      throw new Error(`Invalid --target-specs value '${targetSpecs}'. Expected a positive integer.`);
    }
    return Math.max(1, Math.floor(n));
  })();

  const isoNow = new Date(nowMs).toISOString();
  const shortId = crypto.randomBytes(3).toString('hex');
  const sessionId = `auto-${isoNow.slice(0, 10).replace(/-/g, '')}-${shortId}`;
  const safeGoal = sanitizeLedgerInline(goal, 240) || 'Achieve verified SOLID automation coverage';

  const session = {
    schemaVersion: 1,
    sessionId,
    status: 'active',
    createdAt: isoNow,
    updatedAt: isoNow,
    startedAtMs: nowMs,
    lastCheckinAtMs: nowMs,
    nextCheckinAtMs: nowMs + intervalMs,
    checkinCount: 0,
    cycleCount: 0,
    objectives: {
      goal: safeGoal,
      focus: normalizedFocus,
      routes: normalizedRoutes,
      squad: squad || null,
      targetStage: Math.max(1, Math.min(4, Math.floor(Number(targetStage) || 4))),
      targetSpecs: safeTargetSpecs,
    },
    schedule: {
      intervalLabel: formatDurationHuman(intervalMs),
      intervalMs,
      maxRuntimeMs,
      maxCycles: safeMaxCycles,
    },
    guardrails: {
      maxConsecutiveShardFailures: DEFAULT_MAX_CONSECUTIVE_SHARD_FAILURES,
      workspaceOnly: true,
    },
    failureCounts: Object.create(null),
    quarantined: [],
    decisions: [],
    lastFingerprint: null,
    seenFingerprints: [],
    baselineSnapshot: baselineSnapshot || null,
    lastSnapshot: baselineSnapshot || null,
    lastCheckinDecisionIndex: 0,
  };

  const sessionPath = saveAutonomousSession(rootDir, session);
  const ledgerPath = resolveSafeInRoot(rootDir, AUTONOMOUS_LEDGER_REL_PATH);
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });

  const header = [
    `# Autonomous QE Decision Ledger`,
    ``,
    `- **Session ID:** \`${session.sessionId}\``,
    `- **Started:** \`${isoNow}\``,
    `- **Objective:** ${safeGoal}`,
    `- **Focus:** \`${session.objectives.focus}\` | **Check-In Interval:** \`${session.schedule.intervalLabel}\` (soft pause)`,
    `- **Scope Routes:** ${normalizedRoutes.length > 0 ? normalizedRoutes.map((r) => `\`${sanitizeLedgerInline(r, 120)}\``).join(', ') : '*(all discovered shards)*'}`,
    `- **Guardrails:** workspace-only (no \`git push\`/PR), max ${session.guardrails.maxConsecutiveShardFailures} consecutive failures/shard -> quarantine, max ${session.schedule.maxCycles} cycles${maxRuntimeMs ? `, max runtime ${formatDurationHuman(maxRuntimeMs)}` : ''}`,
    ``,
    `---`,
    ``,
  ].join('\n');
  fs.writeFileSync(ledgerPath, header, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(ledgerPath, 0o600);
  } catch {}

  return { session, sessionPath, ledgerPath };
}

/**
 * Resume a paused autonomous session after a check-in or resolved blocker, with optional objective steering.
 */
export function resumeAutonomousSession(
  rootDir = process.cwd(),
  { goal = null, focus = null, interval = null, routes = null, maxRuntime = null, maxCycles = null, targetSpecs = null, nowMs = Date.now() } = {}
) {
  const session = loadAutonomousSession(rootDir);
  if (!session) {
    throw new Error('No autonomous session found. Start one with: npx cortex orchestrate --autonomous start --goal "<goal>" --interval 1h');
  }
  if (goal) session.objectives.goal = String(goal).trim();
  if (focus) session.objectives.focus = normalizeFocus(focus);
  if (routes !== null && routes !== undefined) session.objectives.routes = normalizeRoutes(routes);
  if (targetSpecs !== null && targetSpecs !== undefined && String(targetSpecs).trim() !== '') {
    const parsedTarget = Number(targetSpecs);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 1) {
      throw new Error(`Invalid --target-specs value '${targetSpecs}'. Expected a positive integer.`);
    }
    session.objectives.targetSpecs = Math.floor(parsedTarget);
  }
  if (interval) {
    const ms = parseDurationMs(interval);
    session.schedule.intervalMs = ms;
    session.schedule.intervalLabel = formatDurationHuman(ms);
  }
  const elapsedMs = Math.max(0, nowMs - (session.startedAtMs || nowMs));
  if (maxRuntime) {
    const parsedMax = parseDurationMs(maxRuntime, { allowNull: true });
    session.schedule.maxRuntimeMs = parsedMax ? elapsedMs + parsedMax : null;
  } else if (session.schedule.maxRuntimeMs && elapsedMs >= session.schedule.maxRuntimeMs) {
    session.schedule.maxRuntimeMs = elapsedMs + (session.schedule.intervalMs || DEFAULT_CHECKIN_INTERVAL_MS);
  }
  if (maxCycles !== null && maxCycles !== undefined && String(maxCycles).trim() !== '') {
    const parsedCycles = Number(maxCycles);
    if (!Number.isFinite(parsedCycles) || parsedCycles < 1) {
      throw new Error(`Invalid --max-cycles value '${maxCycles}'. Expected a positive integer.`);
    }
    session.schedule.maxCycles = Math.max(1, Math.min(500, Math.floor(parsedCycles)));
  } else if (session.schedule.maxCycles && (session.cycleCount || 0) >= session.schedule.maxCycles) {
    session.schedule.maxCycles = Math.min(500, session.schedule.maxCycles + DEFAULT_MAX_CYCLES);
  }

  session.status = 'active';
  session.lastCheckinAtMs = nowMs;
  session.nextCheckinAtMs = nowMs + session.schedule.intervalMs;
  session.lastCheckinDecisionIndex = session.decisions.length;
  session.seenFingerprints = [];
  saveAutonomousSession(rootDir, session);

  appendLedgerMarkdown(
    rootDir,
    [
      `### ▶️ Check-In #${session.checkinCount} Resumed (\`${new Date(nowMs).toISOString()}\`)`,
      `- **Objective:** ${session.objectives.goal}`,
      `- **Focus:** \`${session.objectives.focus}\` | **Next Check-In:** in \`${session.schedule.intervalLabel}\``,
    ].join('\n')
  );

  return session;
}

/**
 * Cleanly stop an autonomous session.
 */
export function stopAutonomousSession(rootDir = process.cwd(), { reason = 'user-stopped', nowMs = Date.now() } = {}) {
  const session = loadAutonomousSession(rootDir);
  if (!session) {
    throw new Error('No autonomous session found to stop.');
  }
  session.status = 'stopped';
  session.stoppedReason = reason;
  saveAutonomousSession(rootDir, session);

  appendLedgerMarkdown(
    rootDir,
    [
      `### 🛑 Session Stopped (\`${new Date(nowMs).toISOString()}\`)`,
      `- **Reason:** ${reason}`,
      `- **Total Cycles:** ${session.cycleCount} | **Decisions Logged:** ${session.decisions.length} | **Quarantined:** ${session.quarantined.length}`,
    ].join('\n')
  );
  return session;
}

/**
 * Record an autonomous decision in both `autonomous-session.json` and `autonomous-decisions.md`.
 */
export function recordAutonomousDecision(rootDir, session, entry, { nowMs = Date.now() } = {}) {
  const decision = {
    cycle: entry.cycle ?? session.cycleCount,
    at: new Date(nowMs).toISOString(),
    gateId: sanitizeLedgerInline(entry.gateId || 'autonomous-step', 80),
    skill: sanitizeLedgerInline(entry.skill || 'agentic-solid-qe', 80),
    action: sanitizeLedgerInline(entry.action || 'auto-decided', 80),
    chosenOptionId: sanitizeLedgerInline(entry.chosenOptionId || '', 80),
    chosenLabel: sanitizeLedgerInline(entry.chosenLabel || '', 240),
    command: sanitizeLedgerInline(entry.command || '', 240),
    rationale: sanitizeLedgerInline(entry.rationale || '', 300),
    alternatives: Array.isArray(entry.alternatives)
      ? entry.alternatives.map((a) => sanitizeLedgerInline(a, 160))
      : [],
    outcome: sanitizeLedgerInline(entry.outcome || 'recorded', 120),
  };
  session.decisions.push(decision);
  saveAutonomousSession(rootDir, session);

  const altText = decision.alternatives.length > 0 ? decision.alternatives.join(', ') : 'none';
  appendLedgerMarkdown(
    rootDir,
    [
      `#### Cycle #${decision.cycle} — \`/${decision.skill}\` (\`${decision.action}\`) · \`${decision.at}\``,
      `- **Decision:** ${decision.chosenLabel || decision.chosenOptionId || decision.command}`,
      decision.command ? `- **Command:** \`${decision.command}\`` : null,
      `- **Rationale:** ${decision.rationale}`,
      `- **Alternatives Considered:** ${altText}`,
      `- **Outcome:** \`${decision.outcome}\``,
    ]
      .filter(Boolean)
      .join('\n')
  );

  return decision;
}

/**
 * Quarantine a failing shard/spec/defect so the autonomous loop continues on remaining unblocked work.
 */
export function quarantineAutonomousItem(
  rootDir,
  session,
  { key, reason, category = 'repeated-failure', defectFile = null, nowMs = Date.now() }
) {
  const normKey = sanitizeLedgerInline(String(key || '').trim().toLowerCase(), 140);
  if (!normKey) throw new Error('Quarantine key is required.');
  const safeReason = sanitizeLedgerInline(reason || 'Quarantined during autonomous execution', 240);
  const safeCategory = sanitizeLedgerInline(category, 80);
  const safeDefect = defectFile ? sanitizeLedgerInline(defectFile, 160) : null;
  const existing = session.quarantined.find((q) => q.key === normKey);
  if (!existing) {
    session.quarantined.push({
      key: normKey,
      reason: safeReason,
      category: safeCategory,
      ...(safeDefect ? { defectFile: safeDefect } : {}),
      at: new Date(nowMs).toISOString(),
    });
  }
  saveAutonomousSession(rootDir, session);
  appendLedgerMarkdown(
    rootDir,
    [
      `> ⚠️ **Quarantined \`${normKey}\`** (\`${safeCategory}\`)${safeDefect ? ` — see \`${safeDefect}\`` : ''}`,
      `> Reason: ${safeReason}`,
    ].join('\n')
  );
  return session;
}

export function isItemQuarantined(session, candidate) {
  if (!session || !Array.isArray(session.quarantined) || session.quarantined.length === 0) return false;
  const hay = String(candidate || '').trim().toLowerCase();
  if (!hay) return false;
  const hayBare = hay.replace(/^[^:]+:/, '').replace(/\.md$/, '');
  const hayBase = path.basename(hayBare);
  return session.quarantined.some((q) => {
    const qKey = String(q.key || '').trim().toLowerCase();
    const bare = qKey.replace(/^[^:]+:/, '').replace(/\.md$/, '');
    const qBase = path.basename(bare);
    if (
      hay === qKey ||
      hayBare === bare ||
      hayBase === bare ||
      (qBase && (hayBare === qBase || hayBase === qBase))
    ) {
      return true;
    }
    // Also match generated scenario IDs for a quarantined shard (e.g. `login-p0`, `--shard login`)
    const needle = qBase || bare;
    if (!needle) return false;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|--shard\\s+)${escaped}(?:-(?:p[0-2]|negative|a11y|perf|security|visual|layout|resilience|nfr))?(?:$|\\s)`).test(hay);
  });
}

/**
 * Determine whether the current state is a hard blocker that MUST pause immediately.
 * Only MFA/CAPTCHA/auth expiry or unconfigured target URL qualify as hard blockers.
 */
export function detectHardBlocker(blueprint, triageReport = null) {
  const gateId = blueprint?.nextAction?.gatePayload?.gateId || '';
  if (gateId === 'stage0-target-url') {
    return {
      blocked: true,
      gateId,
      reason: 'Target application baseUrl is not configured. Provide --url via `npx cortex orchestrate --bootstrap --url <url> --name "<App>" --discover-shards`.',
    };
  }
  if (gateId === 'stage0-auth-session') {
    return {
      blocked: true,
      gateId,
      reason: `Interactive authentication / MFA / CAPTCHA required to save missing persona session(s): ${(blueprint?.targetApp?.missingAuthSessions || []).join(', ')}.`,
    };
  }
  if (triageReport?.rootCause?.category === 'auth-drift') {
    return {
      blocked: true,
      gateId: 'auth-drift-blocker',
      reason: 'Authentication session expired (auth-drift detected). Complete interactive login to refresh `.auth/<persona>.json`, then resume.',
    };
  }
  return { blocked: false, gateId: null, reason: null };
}

/**
 * Check schedule & guardrail limits (max runtime, max cycles, or check-in interval elapsed).
 */
export function checkAutonomousLimits(session, nowMs = Date.now()) {
  const elapsedMs = Math.max(0, nowMs - (session.startedAtMs || nowMs));
  const remainingCheckinMs = Math.max(0, (session.nextCheckinAtMs || nowMs) - nowMs);

  if (session.schedule?.maxRuntimeMs && elapsedMs >= session.schedule.maxRuntimeMs) {
    return {
      limitHit: true,
      type: 'max-runtime',
      elapsedMs,
      remainingCheckinMs: 0,
      message: `Maximum autonomous runtime (${formatDurationHuman(session.schedule.maxRuntimeMs)}) reached.`,
    };
  }
  if (session.schedule?.maxCycles && session.cycleCount >= session.schedule.maxCycles) {
    return {
      limitHit: true,
      type: 'max-cycles',
      elapsedMs,
      remainingCheckinMs,
      message: `Maximum autonomous cycle cap (${session.schedule.maxCycles}) reached.`,
    };
  }
  if (nowMs >= (session.nextCheckinAtMs || 0)) {
    return {
      limitHit: true,
      type: 'checkin-interval',
      elapsedMs,
      remainingCheckinMs: 0,
      message: `Scheduled ${session.schedule?.intervalLabel || '1h'} check-in interval reached — pausing for user progress review.`,
    };
  }
  return {
    limitHit: false,
    type: null,
    elapsedMs,
    remainingCheckinMs,
    message: null,
  };
}

/**
 * Extract significant keywords from a freeform user goal for option scoring.
 */
function extractGoalKeywords(goal) {
  return String(goal || '')
    .toLowerCase()
    .split(/[^a-z0-9/-]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/**
 * Rank `gatePayload.options` against the session's structured objectives (`focus`, `routes`, `goal`, `quarantined`).
 */
export function rankAndSelectGateOption(blueprint, session) {
  const next = blueprint?.nextAction || {};
  const options = Array.isArray(next.gatePayload?.options) ? next.gatePayload.options : [];
  const focus = session?.objectives?.focus || 'full';
  const routes = session?.objectives?.routes || [];
  const goalKeywords = extractGoalKeywords(session?.objectives?.goal || '');

  // If the blueprint targets an uncovered shard that is quarantined (or lower priority than a requested route),
  // inspect queuePreview.uncoveredShards for a better unquarantined shard.
  const uncovered = Array.isArray(blueprint?.queuePreview?.uncoveredShards)
    ? blueprint.queuePreview.uncoveredShards
    : [];
  const unquarantinedShards = uncovered.filter((s) => {
    const raw = typeof s === 'string' ? s : s?.shard || s?.feature || '';
    const slug = path.basename(String(raw), '.md').toLowerCase();
    return !isItemQuarantined(session, raw) && !isItemQuarantined(session, slug);
  });

  if (next.gatePayload?.gateId === 'stage1-scenario-selection') {
    const currentShard = String(next.gatePayload.shard || '').toLowerCase();
    const shardToString = (s) =>
      String(typeof s === 'string' ? s : s?.shard || s?.feature || '').toLowerCase();
    const routeMatchedShard =
      routes.length > 0
        ? unquarantinedShards.find((s) => {
            const raw = shardToString(s);
            return routes.some((r) => {
              const clean = String(r || '').replace(/^\/+/, '').toLowerCase();
              return Boolean(clean) && raw.includes(clean);
            });
          })
        : null;
    const matchedRaw = routeMatchedShard ? shardToString(routeMatchedShard) : '';
    const matchedSlug = matchedRaw
      ? path.basename(matchedRaw, '.md').replace(/[^a-z0-9-]/gi, '-').toLowerCase()
      : '';

    if (
      isItemQuarantined(session, currentShard) ||
      (routeMatchedShard && (!currentShard || matchedSlug !== currentShard))
    ) {
      const target = routeMatchedShard || unquarantinedShards[0];
      if (!target) {
        return { chosen: null, alternatives: [], rationale: 'All remaining uncovered shards are quarantined.', allQuarantined: true };
      }
      const rawPath = typeof target === 'string' ? target : target.shard || target.feature || 'main';
      const slug = path.basename(String(rawPath), '.md').replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'main';
      const scenarioSuffix = focus === 'regression' ? 'negative' : 'p0';
      const charter = focus === 'regression' ? 'boundary-analysis' : 'happy-path-baseline';
      const chosen =
        focus === 'nfr'
          ? pickUnquarantinedNfrShardPivot([routeMatchedShard, ...unquarantinedShards].filter(Boolean).map(shardToString), blueprint, session, isItemQuarantined)
          : {
              id: `${slug}-${scenarioSuffix}`,
              label: `${focus === 'regression' ? '@p1 Boundary & Negative' : '(Recommended) @p0 Happy-Path Baseline'} on shard '${slug}' (${charter})`,
              charter,
              shard: slug,
              command: `npx cortex orchestrate --explore start --shard ${slug} --scenario ${slug}-${scenarioSuffix}`,
            };
      if (!chosen) return { chosen: null, alternatives: options.map((o) => o.id), rationale: 'All NFR dimensions for available Stage 1 shards are quarantined.', allQuarantined: true };
      return {
        chosen,
        alternatives: options.map((o) => o.id),
        rationale: isItemQuarantined(session, currentShard)
          ? `Skipped quarantined shard '${currentShard}'; pivoted to next unblocked shard '${chosen.shard || slug}' aligned with focus '${focus}'.`
          : `Prioritized shard '${chosen.shard || slug}' matching requested route scope (${routes.join(', ')}) with focus '${focus}'.`,
        allQuarantined: false,
      };
    }
  }

  if (options.length === 0) {
    const defaultId = next.skill || 'default-action';
    const namespacedKey = next.skill ? `${next.skill}:${defaultId}` : defaultId;
    if (
      isItemQuarantined(session, namespacedKey) ||
      isItemQuarantined(session, defaultId) ||
      (next.command && isItemQuarantined(session, next.command))
    ) {
      return {
        chosen: null,
        alternatives: [],
        rationale: `Single deterministic action '${namespacedKey}' is currently quarantined.`,
        allQuarantined: true,
      };
    }
    return {
      chosen: {
        id: defaultId,
        label: next.why || next.command || 'Execute next recommended action',
        command: next.command || '',
      },
      alternatives: [],
      rationale: `Single deterministic action available for /${next.skill || 'agentic-solid-qe'}.`,
      allQuarantined: false,
    };
  }

  const eligible = options.filter((o) => !isItemQuarantined(session, o.id) && !isItemQuarantined(session, o.command));
  if (next.gatePayload?.gateId === 'stage1-scenario-selection' && focus === 'nfr' && eligible.every((o) => !detectOptionNfrDimension(o))) {
    const slugs = [next.gatePayload.shard, ...unquarantinedShards.map((s) => (typeof s === 'string' ? s : s?.shard || s?.feature || ''))];
    const pivot = pickUnquarantinedNfrShardPivot(slugs, blueprint, session, isItemQuarantined);
    return pivot
      ? { chosen: pivot, alternatives: eligible.map((o) => o.id), rationale: `Pivoted to next unquarantined NFR dimension '${pivot.nfrDimension}' ('${pivot.id}') on shard '${pivot.shard}' for focus 'nfr'.`, allQuarantined: false }
      : { chosen: null, alternatives: options.map((o) => o.id), rationale: 'All NFR dimensions for available Stage 1 shards are quarantined.', allQuarantined: true };
  }
  if (eligible.length === 0) {
    return {
      chosen: null,
      alternatives: options.map((o) => o.id),
      rationale: 'All candidate gate options are currently quarantined.',
      allQuarantined: true,
    };
  }
  const nonAdvisory = eligible.filter((o) => !o.advisory && !/\s--tape\s+show\b/.test(String(o.command || '')));
  const scored = (nonAdvisory.length > 0 ? nonAdvisory : eligible).map((opt, idx) => {
    const text = `${opt.id || ''} ${opt.label || ''} ${opt.charter || ''} ${opt.command || ''}`.toLowerCase();
    let score = 0;
    const reasons = [];

    if (String(opt.label || '').includes('(Recommended)')) {
      score += 10;
    }

    // Focus alignment (delegated to nfr-orchestration.mjs)
    const focusScore = scoreGateOptionForFocus(opt, focus, blueprint);
    score += focusScore.delta;
    reasons.push(...focusScore.reasons);

    // Route scope match
    for (const r of routes) {
      const cleanRoute = r.replace(/^\/+/, '').toLowerCase();
      if (cleanRoute && text.includes(cleanRoute)) {
        score += 50;
        reasons.push(`matches route '${r}'`);
        break;
      }
    }

    // Goal keyword match
    const matchedKw = goalKeywords.filter((kw) => text.includes(kw));
    if (matchedKw.length > 0) {
      score += Math.min(25, matchedKw.length * 8);
      reasons.push(`matches goal keyword(s): ${matchedKw.slice(0, 3).join(', ')}`);
    }

    // Gentle preference for earlier option on ties
    score -= idx * 0.5;
    return { opt, score, reasons };
  });

  scored.sort((a, b) => b.score - a.score);
  const winner = scored[0];
  const alternatives = scored.slice(1).map((s) => s.opt.id || s.opt.label);
  const rationale =
    winner.reasons.length > 0
      ? `Selected '${winner.opt.id}' (${winner.reasons.join('; ')}).`
      : `Selected highest-ranked recommended option '${winner.opt.id}' for ${blueprint?.maturityStage || 'current stage'}.`;

  return {
    chosen: winner.opt,
    alternatives,
    rationale,
    allQuarantined: false,
  };
}

/**
 * Evaluate whether the session's stated objectives have been achieved.
 */
export function isObjectiveComplete(blueprint, session) {
  const h = blueprint?.healthSnapshot || {};
  const obj = session?.objectives || {};
  const focus = obj.focus || 'full';

  // Target spec count reached cleanly
  if (obj.targetSpecs && h.automatedSpecs >= obj.targetSpecs && h.uncompiledTapes === 0 && h.failingTestArtifacts === 0) {
    return {
      complete: true,
      reason: `Reached target spec count (${h.automatedSpecs}/${obj.targetSpecs}) with 0 uncompiled tapes and 0 failing artifacts.`,
    };
  }

  // Count remaining unquarantined uncovered shards
  const uncovered = Array.isArray(blueprint?.queuePreview?.uncoveredShards)
    ? blueprint.queuePreview.uncoveredShards
    : [];
  const activeUncovered = uncovered.filter((s) => {
    const raw = typeof s === 'string' ? s : s?.shard || s?.feature || '';
    const slug = path.basename(String(raw), '.md').toLowerCase();
    return !isItemQuarantined(session, raw) && !isItemQuarantined(session, slug);
  });
  const hiddenUncovered = Math.max(0, (h.uncoveredShards || 0) - uncovered.length);
  const remainingUncovered = activeUncovered.length + hiddenUncovered;

  if (focus === 'heal' && h.failingTestArtifacts === 0) {
    return { complete: true, reason: 'All failing test artifacts resolved (0 failures remaining).' };
  }

  if (focus === 'migrate' && h.legacyCodeTestsPending === 0 && h.legacySkillsAndPrompts === 0) {
    return { complete: true, reason: 'All legacy skills/prompts and Java/C# test items migrated.' };
  }

  if (
    focus === 'baseline' &&
    remainingUncovered === 0 &&
    h.domainShards > 0 &&
    h.uncompiledTapes === 0 &&
    h.failingTestArtifacts === 0 &&
    h.automatedSpecs > 0
  ) {
    return {
      complete: true,
      reason: `P0 baseline complete across all unblocked shards (${h.automatedSpecs} spec(s), ${session.quarantined.length} quarantined).`,
    };
  }

  const nfrCompletion = evaluateNfrObjectiveComplete(blueprint, session, isItemQuarantined);
  if (nfrCompletion.complete) return nfrCompletion;

  if (
    blueprint?.nextAction?.priority === 7 &&
    h.ciConfigured &&
    h.uncompiledTapes === 0 &&
    h.failingTestArtifacts === 0 &&
    remainingUncovered === 0
  ) {
    const hasExpansionOptions = (blueprint?.nextAction?.gatePayload?.options || []).some(
      (o) => o.id !== 'verify-suite' && !o.advisory && !/\s--tape\s+show\b/.test(String(o.command || '')) && !isItemQuarantined(session, o.id)
    );
    if (!hasExpansionOptions || (focus !== 'regression' && focus !== 'full' && focus !== 'nfr')) {
      return {
        complete: true,
        reason: `All domain shards covered (${h.domainShards}), tapes compiled, zero drift, and CI configured.`,
      };
    }
  }

  return { complete: false, reason: null };
}

/**
 * Format the compact 4-line live decision update emitted after every cycle while the agent continues working.
 */
export function formatLiveDecisionUpdate(decision, session, blueprint, nowMs = Date.now()) {
  const h = blueprint?.healthSnapshot || {};
  const remainingMs = Math.max(0, (session.nextCheckinAtMs || nowMs) - nowMs);
  return [
    `AUTO-DECISION | cycle:#${decision.cycle} | /${decision.skill} | action:${decision.action} | outcome:${decision.outcome}`,
    `CHOSEN        | ${decision.chosenLabel || decision.chosenOptionId}${decision.command ? ` -> ${decision.command}` : ''}`,
    `RATIONALE     | ${decision.rationale}`,
    `PROGRESS      | specs:${h.automatedSpecs || 0} | tapes:${h.recordedTapes || 0} (uncompiled:${h.uncompiledTapes || 0}) | uncovered:${h.uncoveredShards || 0} | fails:${h.failingTestArtifacts || 0} | quarantined:${session.quarantined.length} | next check-in in ${formatDurationHuman(remainingMs)}`,
  ].join('\n');
}

/**
 * Format the structured Progress & Decision Digest emitted at check-in intervals, blockers, or completion.
 */
export function formatCheckinDigest(session, blueprint, { trigger = 'checkin-interval', message = '', nowMs = Date.now() } = {}) {
  const h = blueprint?.healthSnapshot || {};
  const base = session.baselineSnapshot || {};
  const elapsed = formatDurationHuman(Math.max(0, nowMs - (session.startedAtMs || nowMs)));
  const recentDecisions = session.decisions.slice(session.lastCheckinDecisionIndex || 0);

  const deltaSpecs = (h.automatedSpecs || 0) - (base.automatedSpecs || 0);
  const deltaTapes = (h.recordedTapes || 0) - (base.recordedTapes || 0);
  const sign = (n) => (n > 0 ? `+${n}` : `${n}`);

  const titleMap = {
    'checkin-interval': `⏸️ Autonomous QE Check-In #${session.checkinCount} (${session.schedule.intervalLabel} interval reached)`,
    'completed': `✅ Autonomous QE Objective Complete`,
    'blocker': `🚧 Autonomous QE Hard Blocker — Human Input Required`,
    'max-runtime': `⏱️ Autonomous QE Runtime Cap Reached`,
    'max-cycles': `🔁 Autonomous QE Cycle Cap Reached`,
    'stopped': `🛑 Autonomous QE Session Stopped`,
    'status': `📊 Autonomous QE Status Digest`,
  };

  const lines = [
    `### ${titleMap[trigger] || '📊 Autonomous QE Digest'}`,
    `- **Session:** \`${session.sessionId}\` | **Status:** \`${session.status}\` | **Elapsed:** \`${elapsed}\` | **Cycles:** ${session.cycleCount}`,
    `- **Objective:** ${session.objectives.goal} (\`focus: ${session.objectives.focus}\`, check-in every \`${session.schedule.intervalLabel}\`)`,
    message ? `- **Notice:** ${message}` : null,
    `- **Progress:** ${h.automatedSpecs || 0} specs (${sign(deltaSpecs)}), ${h.recordedTapes || 0} tapes (${sign(deltaTapes)}, ${h.uncompiledTapes || 0} uncompiled), ${h.domainShards || 0} shards (${h.uncoveredShards || 0} uncovered), ${h.failingTestArtifacts || 0} failures, CI ${h.ciConfigured ? 'ok' : 'missing'}`,
    ``,
    `#### Decisions Since Last Check-In (${recentDecisions.length})`,
  ].filter((l) => l !== null);

  if (recentDecisions.length === 0) {
    lines.push(`- *(No decisions recorded since last check-in)*`);
  } else {
    for (const d of recentDecisions.slice(-10)) {
      lines.push(`- **#${d.cycle} \`/${d.skill}\` (${d.outcome}):** ${d.chosenLabel || d.command} — *${d.rationale}*`);
    }
    if (recentDecisions.length > 10) {
      lines.push(`- *(+${recentDecisions.length - 10} earlier decisions — see \`${AUTONOMOUS_LEDGER_REL_PATH}\`)*`);
    }
  }

  if (session.quarantined.length > 0) {
    lines.push(``, `#### ⚠️ Quarantined Items & Logged Defects (${session.quarantined.length})`);
    for (const q of session.quarantined) {
      lines.push(`- \`${q.key}\` (\`${q.category}\`): ${q.reason}${q.defectFile ? ` — \`${q.defectFile}\`` : ''}`);
    }
  }

  lines.push(
    ``,
    `#### Next Actions`,
    `- **Continue:** \`npx cortex orchestrate --autonomous resume\` (optional: \`--interval 2h --goal "<updated>"\`)`,
    `- **Stop:** \`npx cortex orchestrate --autonomous stop\``,
    `- **Full Ledger:** \`${AUTONOMOUS_LEDGER_REL_PATH}\``
  );

  return lines.join('\n');
}
