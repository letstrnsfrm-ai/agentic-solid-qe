import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { AppApiClient } from '@shared/api/app-api.client';
import { OrangeHrmSeeder } from '@seeders/orangehrm.seeder';
import { NfrBudgetBuilder } from '@data/nfr-budget.builder';
import { registerOverlayHandlers } from '@shared/ui/overlay-handler';
import { holdForExplore } from '@shared/ui/explore-handshake';
import {
  AccessibilityCollector,
  PerformanceCollector,
  SecurityHygieneCollector,
  attachRuntimeGuard,
} from '@shared/nfr';
import { SideNav } from '@components/side-nav.component';
import { LoginPage } from '@pages/login.page';
import { DashboardPage } from '@pages/dashboard.page';
import { AdminPage } from '@pages/admin.page';
import { PimPage } from '@pages/pim.page';
import { AddEmployeePage } from '@pages/add-employee.page';
import { LeavePage } from '@pages/leave.page';
import { TimePage } from '@pages/time.page';
import { RecruitmentPage } from '@pages/recruitment.page';
import { MyInfoPage } from '@pages/my-info.page';
import { PerformancePage } from '@pages/performance.page';
import { DirectoryPage } from '@pages/directory.page';
import { ClaimPage } from '@pages/claim.page';
import { BuzzPage } from '@pages/buzz.page';

/**
 * Segregated Fixture Contract (OCP & ISP).
 * Every spec injects only the Page, Component, Seeder, or NFR Collector it needs.
 */
export interface AppFixtures {
  apiClient: AppApiClient;
  orangeHrmSeeder: OrangeHrmSeeder;
  a11yCollector: AccessibilityCollector;
  perfCollector: PerformanceCollector;
  securityCollector: SecurityHygieneCollector;
  sideNav: SideNav;
  loginPage: LoginPage;
  dashboardPage: DashboardPage;
  adminPage: AdminPage;
  pimPage: PimPage;
  addEmployeePage: AddEmployeePage;
  leavePage: LeavePage;
  timePage: TimePage;
  recruitmentPage: RecruitmentPage;
  myInfoPage: MyInfoPage;
  performancePage: PerformancePage;
  directoryPage: DirectoryPage;
  claimPage: ClaimPage;
  buzzPage: BuzzPage;
  runtimeGuard: void;
  explorePause: void;
}

const activeExploreContexts = new Map<string, { page: Page; context: BrowserContext; held: boolean }>();

export const test = base.extend<AppFixtures>({
  apiClient: async ({ request }, use) => { await use(new AppApiClient(request)); },
  orangeHrmSeeder: async ({ apiClient }, use) => { await use(new OrangeHrmSeeder(apiClient)); },
  a11yCollector: async ({}, use) => { await use(new AccessibilityCollector()); },
  perfCollector: async ({}, use) => { await use(new PerformanceCollector()); },
  securityCollector: async ({}, use) => { await use(new SecurityHygieneCollector()); },
  sideNav: async ({ page }, use) => { await use(new SideNav(page)); },
  loginPage: async ({ page }, use) => { await use(new LoginPage(page)); },
  dashboardPage: async ({ page }, use) => { await use(new DashboardPage(page)); },
  adminPage: async ({ page }, use) => { await use(new AdminPage(page)); },
  pimPage: async ({ page }, use) => { await use(new PimPage(page)); },
  addEmployeePage: async ({ page }, use) => { await use(new AddEmployeePage(page)); },
  leavePage: async ({ page }, use) => { await use(new LeavePage(page)); },
  timePage: async ({ page }, use) => { await use(new TimePage(page)); },
  recruitmentPage: async ({ page }, use) => { await use(new RecruitmentPage(page)); },
  myInfoPage: async ({ page }, use) => { await use(new MyInfoPage(page)); },
  performancePage: async ({ page }, use) => { await use(new PerformancePage(page)); },
  directoryPage: async ({ page }, use) => { await use(new DirectoryPage(page)); },
  claimPage: async ({ page }, use) => { await use(new ClaimPage(page)); },
  buzzPage: async ({ page }, use) => { await use(new BuzzPage(page)); },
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

export { expect };
