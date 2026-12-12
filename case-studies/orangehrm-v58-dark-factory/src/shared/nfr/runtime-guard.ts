import type { ConsoleMessage, Page, Response, TestInfo } from '@playwright/test';
import type { RuntimeAnomaly, RuntimeGuardPolicy } from './nfr.types';

export type RuntimeGuardOptions = Partial<RuntimeGuardPolicy>;

export interface RuntimeGuardHandle {
  readonly anomalies: readonly RuntimeAnomaly[];
  readonly strict: boolean;
  detach(): void;
  attachReport(testInfo: TestInfo): Promise<void>;
  assertClean(): void;
  flush(testInfo: TestInfo): Promise<void>;
}

const DEFAULT_POLICY: RuntimeGuardPolicy = {
  capturePageErrors: true,
  captureConsoleErrors: true,
  captureServerErrors: true,
  ignoreUrlPatterns: [],
  ignoreMessagePatterns: [],
  maxAnomaliesPerTest: 50,
};

export function isStrictRuntimeGuardEnabled(policy: RuntimeGuardOptions = {}): boolean {
  if (typeof policy.failOnRuntimeAnomalies === 'boolean') {
    return policy.failOnRuntimeAnomalies;
  }
  const raw = process.env.ASQE_STRICT_RUNTIME_GUARD?.trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

function matchesAnyPattern(value: string | undefined, patterns: readonly string[] | undefined): boolean {
  if (!value || !patterns || patterns.length === 0) return false;
  return patterns.some((raw) => {
    try {
      return new RegExp(raw, 'i').test(value);
    } catch {
      return value.includes(raw);
    }
  });
}

/**
 * Runtime NFR & defect telemetry guard (SRP: zero expect() calls).
 * Passive by default; opt-in strict mode via ASQE_STRICT_RUNTIME_GUARD=1 or failOnRuntimeAnomalies: true
 * throws a descriptive Error on assertClean() / flush() when uncaught runtime anomalies occur.
 */
export function attachRuntimeGuard(
  page: Page,
  overrides: RuntimeGuardOptions = {}
): RuntimeGuardHandle {
  const policy: RuntimeGuardPolicy = { ...DEFAULT_POLICY, ...overrides };
  const strict = isStrictRuntimeGuardEnabled(policy);
  const maxAnomalies = policy.maxAnomaliesPerTest ?? 50;
  const anomalies: RuntimeAnomaly[] = [];

  const record = (entry: RuntimeAnomaly): void => {
    if (anomalies.length >= maxAnomalies) return;
    if (matchesAnyPattern(entry.url, policy.ignoreUrlPatterns)) return;
    if (matchesAnyPattern(entry.message, policy.ignoreMessagePatterns)) return;
    anomalies.push(entry);
  };

  const onPageError = (err: Error): void => {
    record({
      kind: 'pageerror',
      message: err?.message || String(err),
      url: page.url(),
      timestamp: new Date().toISOString(),
    });
  };

  const onConsole = (msg: ConsoleMessage): void => {
    if (msg.type() !== 'error') return;
    record({
      kind: 'console.error',
      message: msg.text(),
      url: page.url(),
      timestamp: new Date().toISOString(),
    });
  };

  const onResponse = (res: Response): void => {
    const status = res.status();
    if (status < 500) return;
    record({
      kind: 'http-5xx',
      message: `${res.request().method()} ${res.url()} -> HTTP ${status}`,
      url: res.url(),
      status,
      timestamp: new Date().toISOString(),
    });
  };

  if (policy.capturePageErrors) page.on('pageerror', onPageError);
  if (policy.captureConsoleErrors) page.on('console', onConsole);
  if (policy.captureServerErrors) page.on('response', onResponse);

  const handle: RuntimeGuardHandle = {
    anomalies,
    strict,
    detach(): void {
      if (policy.capturePageErrors) page.off('pageerror', onPageError);
      if (policy.captureConsoleErrors) page.off('console', onConsole);
      if (policy.captureServerErrors) page.off('response', onResponse);
    },
    async attachReport(testInfo: TestInfo): Promise<void> {
      if (anomalies.length === 0) return;
      await testInfo.attach('runtime-anomalies.json', {
        body: Buffer.from(JSON.stringify({ count: anomalies.length, anomalies }, null, 2), 'utf8'),
        contentType: 'application/json',
      });
    },
    assertClean(): void {
      if (!strict || anomalies.length === 0) return;
      const preview = anomalies
        .slice(0, 5)
        .map((a) => `[${a.kind}] ${a.message}`)
        .join('\n  - ');
      throw new Error(
        `[runtimeGuard] Strict mode detected ${anomalies.length} runtime anomaly(ies):\n  - ${preview}`
      );
    },
    async flush(testInfo: TestInfo): Promise<void> {
      handle.detach();
      await handle.attachReport(testInfo);
      handle.assertClean();
    },
  };

  return handle;
}
