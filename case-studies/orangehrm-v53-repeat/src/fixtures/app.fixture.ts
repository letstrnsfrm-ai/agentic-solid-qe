import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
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
import { AdminPage } from '@pages/admin.page';
import { AddEmployeePage } from '@pages/add-employee.page';
import { BuzzPage } from '@pages/buzz.page';
import { ClaimPage } from '@pages/claim.page';
import { DashboardPage } from '@pages/dashboard.page';
import { DirectoryPage } from '@pages/directory.page';
import { LeavePage } from '@pages/leave.page';
import { LoginPage } from '@pages/login.page';
import { MyInfoPage } from '@pages/my-info.page';
import { PerformancePage } from '@pages/performance.page';
import { PimPage } from '@pages/pim.page';
import { RecruitmentPage } from '@pages/recruitment.page';
import { TimePage } from '@pages/time.page';
import { SideNav } from '@components/side-nav.component';
import { EmployeeSearch } from '@components/employee-search.component';

/**
 * Segregated Fixture Contract (OCP & ISP).
 * Register Page and Component objects here (never call `new *Page(page)` inside specs).
 */
export interface AppFixtures {
  apiClient: AppApiClient;
  stateSeeder: StateSeeder;
  a11yCollector: AccessibilityCollector;
  perfCollector: PerformanceCollector;
  securityCollector: SecurityHygieneCollector;
  runtimeGuard: void;
  explorePause: void;
  /** Page/Component DI fixtures (v0.51.0 audit pattern): specs take pages
   * from here instead of `new` in the spec file, so audit:solid's Fixture
   * DI rule stays green. */
  adminPage: AdminPage;
  addEmployeePage: AddEmployeePage;
  buzzPage: BuzzPage;
  claimPage: ClaimPage;
  dashboardPage: DashboardPage;
  directoryPage: DirectoryPage;
  leavePage: LeavePage;
  loginPage: LoginPage;
  myInfoPage: MyInfoPage;
  performancePage: PerformancePage;
  pimPage: PimPage;
  recruitmentPage: RecruitmentPage;
  timePage: TimePage;
  sideNav: SideNav;
  employeeSearch: EmployeeSearch;
}

const activeExploreContexts = new Map<string, { page: Page; context: BrowserContext; held: boolean }>();

export const test = base.extend<AppFixtures>({
  apiClient: async ({ request }, use) => {
    await use(new AppApiClient(request));
  },
  adminPage: async ({ page }, use) => {
    await use(new AdminPage(page));
  },
  addEmployeePage: async ({ page }, use) => {
    await use(new AddEmployeePage(page));
  },
  buzzPage: async ({ page }, use) => {
    await use(new BuzzPage(page));
  },
  claimPage: async ({ page }, use) => {
    await use(new ClaimPage(page));
  },
  dashboardPage: async ({ page }, use) => {
    await use(new DashboardPage(page));
  },
  directoryPage: async ({ page }, use) => {
    await use(new DirectoryPage(page));
  },
  leavePage: async ({ page }, use) => {
    await use(new LeavePage(page));
  },
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  myInfoPage: async ({ page }, use) => {
    await use(new MyInfoPage(page));
  },
  performancePage: async ({ page }, use) => {
    await use(new PerformancePage(page));
  },
  pimPage: async ({ page }, use) => {
    await use(new PimPage(page));
  },
  recruitmentPage: async ({ page }, use) => {
    await use(new RecruitmentPage(page));
  },
  timePage: async ({ page }, use) => {
    await use(new TimePage(page));
  },
  sideNav: async ({ page }, use) => {
    await use(new SideNav(page));
  },
  employeeSearch: async ({ page }, use) => {
    await use(new EmployeeSearch(page));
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
