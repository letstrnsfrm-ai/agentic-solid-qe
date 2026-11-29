import { test as base } from '@playwright/test';
import { LeavePage } from '@pages/leave.page';
import { TimePage } from '@pages/time.page';
import { RecruitmentPage } from '@pages/recruitment.page';
import { MyInfoPage } from '@pages/myinfo.page';
import { AdminLookupsPage } from '@pages/admin-lookups.page';
import { PerformancePage } from '@pages/performance.page';
import { DirectoryPage } from '@pages/directory.page';
import { ClaimPage } from '@pages/claim.page';
import { BuzzPage } from '@pages/buzz.page';
import { AdminOrgPage } from '@pages/admin-org.page';
import { MaintenancePage } from '@pages/maintenance.page';

export interface ModuleFixtures {
  leavePage: LeavePage;
  timePage: TimePage;
  recruitmentPage: RecruitmentPage;
  myInfoPage: MyInfoPage;
  adminLookupsPage: AdminLookupsPage;
  performancePage: PerformancePage;
  directoryPage: DirectoryPage;
  claimPage: ClaimPage;
  buzzPage: BuzzPage;
  adminOrgPage: AdminOrgPage;
  maintenancePage: MaintenancePage;
}

/**
 * Segregated Module Fixtures (OCP & ISP), merged into app.fixture.ts via mergeTests().
 */
export const moduleFixtures = base.extend<ModuleFixtures>({
  leavePage: async ({ page }, use) => {
    await use(new LeavePage(page));
  },
  timePage: async ({ page }, use) => {
    await use(new TimePage(page));
  },
  recruitmentPage: async ({ page }, use) => {
    await use(new RecruitmentPage(page));
  },
  myInfoPage: async ({ page }, use) => {
    await use(new MyInfoPage(page));
  },
  adminLookupsPage: async ({ page }, use) => {
    await use(new AdminLookupsPage(page));
  },
  performancePage: async ({ page }, use) => {
    await use(new PerformancePage(page));
  },
  directoryPage: async ({ page }, use) => {
    await use(new DirectoryPage(page));
  },
  claimPage: async ({ page }, use) => {
    await use(new ClaimPage(page));
  },
  buzzPage: async ({ page }, use) => {
    await use(new BuzzPage(page));
  },
  adminOrgPage: async ({ page }, use) => {
    await use(new AdminOrgPage(page));
  },
  maintenancePage: async ({ page }, use) => {
    await use(new MaintenancePage(page));
  },
});
