import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI || process.env.TF_BUILD);

// Load .env for local runs only (Node >= 20.12); CI supplies env vars directly.
if (!isCI) {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* no .env present */
  }
}

function resolveSafeBaseUrl(rawUrl: string | undefined): string {
  const candidate = (rawUrl || '').trim();
  if (!candidate) return "https://opensource-demo.orangehrmlive.com";
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid BASE_URL protocol '${parsed.protocol}'. Only http: and https: are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Invalid BASE_URL: embedded credentials in URL are forbidden.');
  }
  return candidate;
}

const hasAuthSetup = fs.existsSync('tests/auth.setup.ts');
const systemMapReporter: [string][] = fs.existsSync('./scripts/system-map-reporter.mjs')
  ? [['./scripts/system-map-reporter.mjs']]
  : [];
const rawCdpPort = !isCI && /^\d{4,5}$/.test(process.env.EXPLORE_CDP_PORT || '')
  ? Number(process.env.EXPLORE_CDP_PORT)
  : undefined;
const exploreCdpPort =
  rawCdpPort !== undefined && rawCdpPort >= 1024 && rawCdpPort <= 65535 ? rawCdpPort : undefined;

function resolveSafeProxyUrl(rawProxy: string | undefined): { server: string } | undefined {
  const candidate = (rawProxy || '').trim();
  if (!candidate) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid PLAYWRIGHT_PROXY URL '${candidate}'. Expected a valid http:// or https:// URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid PLAYWRIGHT_PROXY protocol '${parsed.protocol}'. Only http: and https: are allowed.`);
  }
  return { server: candidate };
}

const optionalProxy = resolveSafeProxyUrl(process.env.PLAYWRIGHT_PROXY);

const authStorageState = hasAuthSetup ? { storageState: '.auth/standard.json' } : {};

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0, // case-study policy: no retries anywhere (CI Policy Hygiene)
  workers: isCI ? 4 : undefined,
  // Raw JSON per run for phase-3 evidence (override path with PW_JSON_OUTPUT).
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: process.env.PW_JSON_OUTPUT ?? 'test-results/results.json' }],
    ...systemMapReporter,
  ],
  timeout: 60_000,
  use: {
    baseURL: resolveSafeBaseUrl(process.env.BASE_URL),
    ...(optionalProxy ? { proxy: optionalProxy } : {}),
    // Match your app's test-id attribute (e.g. 'data-testid'); unused if you locate by role/label/placeholder.
    testIdAttribute: 'data-test',
    // Opt-in for local networks with TLS-intercepting proxies. Blocked in CI unless ALLOW_CI_INSECURE_TLS=1 is set.
    ignoreHTTPSErrors:
      process.env.IGNORE_HTTPS_ERRORS === '1' &&
      (!isCI || process.env.ALLOW_CI_INSECURE_TLS === '1'),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
  },
  projects: [
    ...(hasAuthSetup ? [{ name: 'setup', testMatch: /.*\.setup\.ts/ }] : []),
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...authStorageState,
        ...(exploreCdpPort
          ? {
              launchOptions: {
                args: [
                  '--remote-debugging-address=127.0.0.1',
                  `--remote-debugging-port=${exploreCdpPort}`,
                ],
              },
            }
          : {}),
      },
      ...(hasAuthSetup ? { dependencies: ['setup'] } : {}),
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], ...authStorageState },
      ...(hasAuthSetup ? { dependencies: ['setup'] } : {}),
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], ...authStorageState },
      ...(hasAuthSetup ? { dependencies: ['setup'] } : {}),
    },
  ],
});
