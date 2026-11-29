import path from 'node:path';

/**
 * Pit-of-Success starter scaffolds emitted by `cortex init`.
 * Keeps `scripts/sync-skills.mjs` under the script-size ratchet while ensuring every
 * initialized consumer project starts with:
 *   - Active NFR collectors + passive runtimeGuard ({ auto: true }) consuming NfrBudgetBuilder
 *   - Typed API Client (ApiClientContract) & State Seeder (StateSeederContract) wired into app.fixture.ts
 *   - Optional proxy/TLS env vars documented in .env.example
 */

export function buildStateSeederTemplate() {
  return `import type { StateSeederContract } from '@contracts/state-seeder.contract';
import type { AppApiClient } from '@shared/api/app-api.client';

export interface SeededStateHandle {
  readonly id: string;
  readonly source: 'api' | 'fallback';
  readonly metadata?: Record<string, unknown>;
}

/**
 * Composable Domain State Seeder (LSP — zero expect() calls).
 * Extend or compose specialized seeders (e.g., EmployeeSeeder, OrderSeeder) so specs
 * read live state or create isolated records via API instead of hardcoding volatile UI data.
 */
export class StateSeeder implements StateSeederContract<{ endpoint?: string }, SeededStateHandle> {
  constructor(private readonly api: AppApiClient) {}

  async seed(input?: { endpoint?: string }): Promise<SeededStateHandle> {
    if (input?.endpoint) {
      const res = await this.api.getJson<Record<string, unknown>>(input.endpoint);
      return {
        id: String((res.body as { id?: unknown } | null)?.id ?? 'live-state'),
        source: res.ok ? 'api' : 'fallback',
        metadata: res.body ?? undefined,
      };
    }
    return { id: \`seed-\${Date.now()}\`, source: 'fallback' };
  }
}
`;
}

export function buildAppFixtureTemplate() {
  return `import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { AppApiClient } from '@shared/api/app-api.client';
import { StateSeeder } from '@seeders/state.seeder';
import { NfrBudgetBuilder } from '@data/nfr-budget.builder';
import { registerOverlayHandlers } from '@shared/ui/overlay-handler';
import { holdForExplore } from '@shared/ui/explore-handshake';
import {
  AccessibilityCollector,
  PerformanceCollector,
  SecurityHygieneCollector,
  attachRuntimeGuard,
} from '@shared/nfr';

/**
 * Segregated Fixture Contract (OCP & ISP).
 * Register Page and Component objects here (never call \`new *Page(page)\` inside specs).
 */
export interface AppFixtures {
  apiClient: AppApiClient;
  stateSeeder: StateSeeder;
  a11yCollector: AccessibilityCollector;
  perfCollector: PerformanceCollector;
  securityCollector: SecurityHygieneCollector;
  runtimeGuard: void;
  explorePause: void;
}

const activeExploreContexts = new Map<string, { page: Page; context: BrowserContext; held: boolean }>();

export const test = base.extend<AppFixtures>({
  apiClient: async ({ request }, use) => {
    await use(new AppApiClient(request));
  },
  stateSeeder: async ({ apiClient }, use) => {
    await use(new StateSeeder(apiClient));
  },
  a11yCollector: async ({}, use) => {
    await use(new AccessibilityCollector());
  },
  perfCollector: async ({}, use) => {
    await use(new PerformanceCollector());
  },
  securityCollector: async ({}, use) => {
    await use(new SecurityHygieneCollector());
  },
  runtimeGuard: [
    async ({ page }, use, testInfo) => {
      const guard = attachRuntimeGuard(page, NfrBudgetBuilder.runtimeGuard());
      try {
        await use();
      } finally {
        guard.detach();
        await guard.attachReport(testInfo);
      }
    },
    { auto: true },
  ],
  explorePause: [
    async ({ page, context }, use, testInfo) => {
      await registerOverlayHandlers(page);
      const state = { page, context, held: false };
      activeExploreContexts.set(testInfo.testId, state);
      try {
        await use();
        if (process.env.PW_PAUSE_FOR_EXPLORE === '1' && !process.env.CI && !state.held) {
          state.held = true;
          await holdForExplore(page, context);
        }
      } finally {
        activeExploreContexts.delete(testInfo.testId);
      }
    },
    { auto: true },
  ],
});

if (!process.env.CI && process.env.PW_PAUSE_FOR_EXPLORE === '1' && process.env.PW_EXPLORE_UNTIL_STEP) {
  const targetStep = process.env.PW_EXPLORE_UNTIL_STEP.toLowerCase();
  const originalStep = test.step.bind(test);
  test.step = (async <T>(title: string, body: () => Promise<T>, options?: { box?: boolean }): Promise<T> => {
    const result = await originalStep(title, body, options);
    if (title.toLowerCase().includes(targetStep)) {
      let active: { page: Page; context: BrowserContext; held: boolean } | undefined;
      try {
        active = activeExploreContexts.get(test.info().testId);
      } catch {
        /* outside test context */
      }
      if (active && !active.held) {
        active.held = true;
        await holdForExplore(active.page, active.context, { pausedAtStep: title });
      }
    }
    return result;
  }) as typeof test.step;
}

export { expect };
`;
}

export function buildEnvExampleTemplate(resolvedUrl) {
  return `# Agentic-SOLID-QE Environment & Persona Credentials Template
# Copy this file to .env (git-ignored by init) and supply values for your environment.
BASE_URL=${resolvedUrl}
TEST_USERNAME=test.user@example.com
TEST_PASSWORD=
# Optional sandbox / corporate proxy settings:
# PLAYWRIGHT_PROXY=http://127.0.0.1:18080
# IGNORE_HTTPS_ERRORS=1
`;
}

export function scaffoldStarterTemplates({ targetRoot, resolvedUrl, overwrite, writeFileSafe }) {
  writeFileSafe(
    path.join(targetRoot, 'src/seeders/state.seeder.ts'),
    buildStateSeederTemplate(),
    { overwrite }
  );
  writeFileSafe(
    path.join(targetRoot, 'src/fixtures/app.fixture.ts'),
    buildAppFixtureTemplate(),
    { overwrite }
  );
  writeFileSafe(
    path.join(targetRoot, '.env.example'),
    buildEnvExampleTemplate(resolvedUrl),
    { overwrite: false }
  );
}
