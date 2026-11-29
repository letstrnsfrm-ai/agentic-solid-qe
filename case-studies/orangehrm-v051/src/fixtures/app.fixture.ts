import { DirectorySearchP0Page } from '@pages/directory-search-p0.page';
import { RecruitmentCandidatesP0Page } from '@pages/recruitment-candidates-p0.page';
import { LeaveListP0Page } from '@pages/leave-list-p0.page';
import { LoginPage } from '@pages/login.page';
import { DashboardPage } from '@pages/dashboard.page';
import { PimPage } from '@pages/pim.page';
import { OrangeHrmApiClient } from '@api/orangehrm.api';
import { EmployeeSeeder } from '@seeders/employee.seeder';
import { PimEmployeesP0Page } from '@pages/pim-employees-p0.page';
import { AdminUsersP0Page } from '@pages/admin-users-p0.page';
import { OrangehrmLoginInvalidPage } from '@pages/orangehrm-login-invalid.page';
import { DashboardWidgetsP0Page } from '@pages/dashboard-widgets-p0.page';
import { OrangehrmLoginP0Page } from '@pages/orangehrm-login-p0.page';
import { test as base, expect, mergeTests, type BrowserContext, type Page } from '@playwright/test';
import { moduleFixtures } from '@fixtures/modules.fixture';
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
 * Register Page and Component objects here (never call `new *Page(page)` inside specs).
 */
export interface AppFixtures {
  directorySearchP0Page: DirectorySearchP0Page;
  recruitmentCandidatesP0Page: RecruitmentCandidatesP0Page;
  leaveListP0Page: LeaveListP0Page;
  loginPage: LoginPage;
  dashboardPage: DashboardPage;
  pimPage: PimPage;
  orangeHrmApi: OrangeHrmApiClient;
  employeeSeeder: EmployeeSeeder;
  pimEmployeesP0Page: PimEmployeesP0Page;
  adminUsersP0Page: AdminUsersP0Page;
  orangehrmLoginInvalidPage: OrangehrmLoginInvalidPage;
  dashboardWidgetsP0Page: DashboardWidgetsP0Page;
  orangehrmLoginP0Page: OrangehrmLoginP0Page;
  apiClient: AppApiClient;
  stateSeeder: StateSeeder;
  a11yCollector: AccessibilityCollector;
  perfCollector: PerformanceCollector;
  securityCollector: SecurityHygieneCollector;
  runtimeGuard: void;
  explorePause: void;
}

const activeExploreContexts = new Map<string, { page: Page; context: BrowserContext; held: boolean }>();

export const test = mergeTests(base, moduleFixtures).extend<AppFixtures>({
  directorySearchP0Page: async ({ page }, use) => {
    await use(new DirectorySearchP0Page(page));
  },
  recruitmentCandidatesP0Page: async ({ page }, use) => {
    await use(new RecruitmentCandidatesP0Page(page));
  },
  leaveListP0Page: async ({ page }, use) => {
    await use(new LeaveListP0Page(page));
  },
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  dashboardPage: async ({ page }, use) => {
    await use(new DashboardPage(page));
  },
  pimPage: async ({ page }, use) => {
    await use(new PimPage(page));
  },
  orangeHrmApi: async ({ request }, use) => {
    await use(new OrangeHrmApiClient(request));
  },
  employeeSeeder: async ({ orangeHrmApi }, use) => {
    const seeder = new EmployeeSeeder(orangeHrmApi);
    try {
      await use(seeder);
    } finally {
      await seeder.teardown();
    }
  },
  pimEmployeesP0Page: async ({ page }, use) => {
    await use(new PimEmployeesP0Page(page));
  },
  adminUsersP0Page: async ({ page }, use) => {
    await use(new AdminUsersP0Page(page));
  },
  orangehrmLoginInvalidPage: async ({ page }, use) => {
    await use(new OrangehrmLoginInvalidPage(page));
  },
  dashboardWidgetsP0Page: async ({ page }, use) => {
    await use(new DashboardWidgetsP0Page(page));
  },
  orangehrmLoginP0Page: async ({ page }, use) => {
    await use(new OrangehrmLoginP0Page(page));
  },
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
