import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SCRIPTS_DIR = path.resolve(__dirname, '..');
export const REPO_ROOT = path.resolve(SCRIPTS_DIR, '..');

/**
 * Execute any script under `scripts/` in a child Node.js process.
 * Pure opaque-box subprocess invocation with deterministic env defaults.
 */
export function runCli(scriptRel, args = [], cwd = REPO_ROOT, env = {}) {
  const scriptAbs = path.isAbsolute(scriptRel)
    ? scriptRel
    : path.join(SCRIPTS_DIR, scriptRel);
  const res = spawnSync(process.execPath, [scriptAbs, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      NO_COLOR: '1',
      FORCE_COLOR: '0',
      CI: '',
      GITHUB_ACTIONS: '',
      ...env,
    },
  });
  const stdout = res.stdout || '';
  const stderr = res.stderr || '';
  return {
    status: res.status,
    signal: res.signal,
    stdout,
    stderr,
    combined: `${stdout}\n${stderr}`,
    error: res.error || null,
  };
}

/**
 * Invoke the top-level `cortex` CLI (`scripts/sync-skills.mjs`).
 */
export function runCortex(args = [], cwd = REPO_ROOT, env = {}) {
  return runCli('sync-skills.mjs', args, cwd, env);
}

/**
 * Extract and parse a JSON payload from CLI stdout.
 * Handles CLIs that emit diagnostic lines before or after the JSON document.
 */
export function parseJsonOutput(stdout, label = 'CLI stdout') {
  const raw = String(stdout || '').trim();
  if (!raw) {
    throw new Error(`Expected JSON in ${label}, but stdout was empty.`);
  }
  try {
    return JSON.parse(raw);
  } catch {
    // Fall back to extracting outermost JSON object/array from mixed stdout
  }

  const firstObj = raw.indexOf('{');
  const firstArr = raw.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';
  if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
    start = firstObj;
    openChar = '{';
    closeChar = '}';
  } else if (firstArr !== -1) {
    start = firstArr;
    openChar = '[';
    closeChar = ']';
  }

  if (start !== -1) {
    const end = raw.lastIndexOf(closeChar);
    if (end > start) {
      const candidate = raw.slice(start, end + 1);
      try {
        return JSON.parse(candidate);
      } catch (err) {
        throw new Error(
          `Failed to parse JSON (${openChar}...${closeChar}) from ${label}: ${err.message}\n--- stdout ---\n${raw.slice(0, 600)}`
        );
      }
    }
  }

  throw new Error(
    `No JSON payload found in ${label}.\n--- stdout ---\n${raw.slice(0, 600)}`
  );
}

/**
 * Create an isolated temporary workspace directory and guarantee cleanup.
 */
export async function withTempWorkspace(prefix, fn) {
  const safePrefix = String(prefix || 'ws').replace(/[^a-zA-Z0-9_-]/g, '-');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `asqe-e2e-${safePrefix}-`));
  try {
    return await fn(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Initialize a real target workspace via `scripts/sync-skills.mjs init`.
 */
export function bootstrapWorkspace(tmpDir, opts = {}) {
  const url = opts.url || 'https://staging.example.test';
  const name = opts.name || 'E2E Sample App';
  const args = ['init', tmpDir, '--url', url, '--name', name];
  if (opts.squad) {
    args.push('--squad', opts.squad);
  }
  if (Array.isArray(opts.extraArgs)) {
    args.push(...opts.extraArgs);
  }
  const res = runCortex(args, REPO_ROOT, opts.env || {});
  assert.equal(
    res.status,
    0,
    `bootstrapWorkspace failed (exit ${res.status}):\n${res.combined}`
  );
  return res;
}

/**
 * Write a UTF-8 fixture file inside a workspace, creating parent directories.
 */
export function writeFixtureFile(root, relPath, content) {
  const absPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const text =
    typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`;
  fs.writeFileSync(absPath, text, 'utf8');
  return absPath;
}

/**
 * Build a strictly schema-valid Session Tape JSON (`additionalProperties: false`).
 */
export function makeMinimalTape(overrides = {}) {
  const scenarioId = overrides.scenarioId || 'checkout-happy-path';
  const base = {
    schemaVersion: '1.0.0',
    scenarioId,
    title: overrides.title || 'Standard user completes checkout flow',
    charter: overrides.charter || 'happy-path-baseline',
    recordedAt: overrides.recordedAt || '2026-11-30T12:00:00.000Z',
    baseUrl: overrides.baseUrl || 'https://staging.example.test',
    persona: overrides.persona || {
      role: 'standard',
      dataBuilderRef: 'UserBuilder.standardUser()',
    },
    preconditions: overrides.preconditions || [
      'Application staging environment is reachable',
    ],
    semanticSteps: overrides.semanticSteps || [
      {
        stepIndex: 1,
        intent: 'Open the checkout page',
        businessStep: 'Open checkout page',
        pageRoute: '/checkout',
        action: 'goto',
        componentCandidate: 'CheckoutFormComponent',
        locatorContract: {
          strategy: 'url',
          value: '/checkout',
        },
      },
      {
        stepIndex: 2,
        intent: 'Submit the checkout order',
        businessStep: 'Submit order',
        pageRoute: '/checkout',
        action: 'click',
        componentCandidate: 'CheckoutFormComponent',
        locatorContract: {
          strategy: 'getByRole',
          role: 'button',
          value: 'Place Order',
          nameExact: true,
        },
      },
    ],
    networkContracts: overrides.networkContracts || [
      {
        urlPattern: '/api/orders',
        method: 'POST',
        expectedStatus: 201,
      },
    ],
    expectedStates: overrides.expectedStates || [
      {
        description: 'Order confirmation heading is visible',
        businessStep: 'Verify order confirmation',
        assertionType: 'toBeVisible',
        targetComponent: 'CheckoutFormComponent',
        targetProperty: 'confirmationHeading',
        expectedValueRef: 'UserBuilder.standardUser',
      },
    ],
  };

  const optionalKeys = [
    'tags',
    'apiBaseUrl',
    'actors',
    'resumesFrom',
    'capturedVariables',
    'datasets',
    'ontology',
  ];
  for (const key of optionalKeys) {
    if (overrides[key] !== undefined) {
      base[key] = overrides[key];
    }
  }
  return base;
}

/**
 * Build a valid `reports/.coverage-state.json` payload matching SystemMapReporter
 * and M4/M5 runtime health contracts.
 */
export function makeCoverageState(overrides = {}) {
  const completedAt = overrides.updatedAt || '2026-11-30T12:05:00.000Z';
  const base = {
    schemaVersion: '1.0.0',
    lastRun: overrides.lastRun || {
      completedAt,
      status: 'passed',
      durationMs: 1420,
      passed: 1,
      failed: 0,
      skipped: 0,
      totalExecuted: 1,
    },
    tests: overrides.tests || {
      'tests/checkout-happy-path.spec.ts::Standard user completes checkout flow': {
        status: 'passed',
        durationMs: 1420,
        steps: ['Open checkout page', 'Submit order', 'Verify order confirmation'],
        ranAt: completedAt,
      },
    },
    waveSnapshots: overrides.waveSnapshots || [],
  };
  if (overrides.runtimeAnomalies !== undefined) {
    base.runtimeAnomalies = overrides.runtimeAnomalies;
  }
  if (overrides.nfrAnnotations !== undefined) {
    base.nfrAnnotations = overrides.nfrAnnotations;
  }
  return base;
}
