import fs from 'node:fs';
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
 * Register Page and Component objects here (never call `new *Page(page)` inside specs).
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
  apiClient: async ({ playwright }, use) => {
    // API live-reads need the same proxy + auth state as the browser;
    // the bare `request` fixture inherits neither reliably.
    const proxy = process.env.PLAYWRIGHT_PROXY;
    const ctx = await playwright.request.newContext({
      baseURL: process.env.BASE_URL,
      ...(fs.existsSync('.auth/standard.json') ? { storageState: '.auth/standard.json' } : {}),
      ...(proxy ? { proxy: { server: proxy } } : {}),
    });
    try {
      await use(new AppApiClient(ctx));
    } finally {
      await ctx.dispose();
    }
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
        const statePath = path.join('.auth', `${safeName}.json`);
        if (!fs.existsSync(statePath)) {
          throw new Error(
            `Missing storageState '${statePath}' for persona '${safeName}'. Run tests/auth.setup.ts (or /00-env-bootstrap) to mint it before calling asPersona('${safeName}').`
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
