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

export interface SeededStateInput {
  readonly endpoint?: string;
  readonly payload?: Record<string, unknown>;
  readonly teardownEndpoint?: string;
}

export interface SeededStateHandle {
  readonly id: string;
  readonly source: 'api' | 'fallback';
  readonly teardownEndpoint?: string;
  readonly metadata?: Record<string, unknown>;
}

/**
 * Composable Domain State Seeder (LSP — zero expect() calls).
 * Extend or compose specialized seeders (e.g., EmployeeSeeder, OrderSeeder) so specs
 * seed isolated records via API and automatically tear them down in fixture teardown.
 */
export class StateSeeder implements StateSeederContract<SeededStateInput, SeededStateHandle> {
  private readonly seededHandles: SeededStateHandle[] = [];

  constructor(private readonly api: AppApiClient) {}

  async seed(input?: SeededStateInput): Promise<SeededStateHandle> {
    if (input?.endpoint) {
      const res = input.payload
        ? await this.api.postJson<Record<string, unknown>>(input.endpoint, input.payload)
        : await this.api.getJson<Record<string, unknown>>(input.endpoint);
      const id = String((res.body as { id?: unknown } | null)?.id ?? 'live-state');
      const handle: SeededStateHandle = {
        id,
        source: res.ok ? 'api' : 'fallback',
        teardownEndpoint: input.teardownEndpoint?.replace(':id', encodeURIComponent(id)),
        metadata: res.body ?? undefined,
      };
      if (handle.teardownEndpoint) this.seededHandles.push(handle);
      return handle;
    }
    return { id: \`seed-\${Date.now()}\`, source: 'fallback' };
  }

  async teardown(handle: SeededStateHandle): Promise<void> {
    if (!handle.teardownEndpoint) return;
    await this.api.deleteJson(handle.teardownEndpoint);
  }

  async teardownAll(): Promise<void> {
    while (this.seededHandles.length > 0) {
      const handle = this.seededHandles.pop();
      if (handle) await this.teardown(handle);
    }
  }
}
`;
}

export function buildAppFixtureTemplate() {
  return `import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { AppApiClient } from '@shared/api/app-api.client';
import { StateSeeder } from '@seeders/state.seeder';
import { NfrBudgetBuilder } from '@data/nfr-budget.builder';
import { registerOverlayHandlers } from '@shared/ui/overlay-handler';
import { holdForExplore } from '@shared/ui/explore-handshake';
import {
  AccessibilityCollector,
  LayoutCollector,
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
  asPersona: (persona: 'admin' | 'standard' | 'anonymous' | (string & {})) => Promise<BrowserContext>;
  a11yCollector: AccessibilityCollector;
  perfCollector: PerformanceCollector;
  securityCollector: SecurityHygieneCollector;
  layoutCollector: LayoutCollector;
  runtimeGuard: void;
  explorePause: void;
}

const activeExploreContexts = new Map<string, { page: Page; context: BrowserContext; held: boolean }>();

export const test = base.extend<AppFixtures>({
  apiClient: async ({ request }, use) => {
    await use(new AppApiClient(request));
  },
  stateSeeder: async ({ apiClient }, use) => {
    const seeder = new StateSeeder(apiClient);
    try {
      await use(seeder);
    } finally {
      await seeder.teardownAll();
    }
  },
  asPersona: async ({ browser }, use) => {
    const opened: BrowserContext[] = [];
    try {
      await use(async (persona) => {
        const safeName = String(persona).replace(/[^a-zA-Z0-9_-]/g, '');
        if (!safeName || safeName === 'anonymous') {
          const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
          opened.push(ctx);
          return ctx;
        }
        const statePath = path.join('.auth', \`\${safeName}.json\`);
        if (!fs.existsSync(statePath)) {
          throw new Error(
            \`Missing storageState '\${statePath}' for persona '\${safeName}'. Run tests/auth.setup.ts (or /00-env-bootstrap) to mint it before calling asPersona('\${safeName}').\`
          );
        }
        const ctx = await browser.newContext({ storageState: statePath });
        opened.push(ctx);
        return ctx;
      });
    } finally {
      for (const ctx of opened) {
        await ctx.close().catch(() => undefined);
      }
    }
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
  layoutCollector: async ({}, use) => {
    await use(new LayoutCollector());
  },
  runtimeGuard: [
    async ({ page }, use, testInfo) => {
      const guard = attachRuntimeGuard(page, NfrBudgetBuilder.runtimeGuard());
      let testError: unknown;
      try {
        await use();
      } catch (err) {
        testError = err;
        throw err;
      } finally {
        guard.detach();
        await guard.attachReport(testInfo);
        if (!testError) guard.assertClean();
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
# Optional multi-persona RBAC credentials (minted into .auth/admin.json & .auth/standard.json):
# ADMIN_USERNAME=admin@example.com
# ADMIN_PASSWORD=
# Set to 1 in CI to fail tests on uncaught page errors, console errors, or HTTP 5xx responses:
# ASQE_STRICT_RUNTIME_GUARD=1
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
