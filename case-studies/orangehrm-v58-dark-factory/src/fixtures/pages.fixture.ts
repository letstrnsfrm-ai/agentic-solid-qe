import { test as base, expect } from '@fixtures/app.fixture';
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
import { SideNav } from '@components/side-nav.component';

/**
 * Page-object fixtures (fixture DI): specs receive ready page objects
 * and never construct them or touch raw locators themselves.
 */
export interface PageFixtures {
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
  sideNav: SideNav;
}

export const test = base.extend<PageFixtures>({
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  dashboardPage: async ({ page }, use) => use(new DashboardPage(page)),
  adminPage: async ({ page }, use) => use(new AdminPage(page)),
  pimPage: async ({ page }, use) => use(new PimPage(page)),
  addEmployeePage: async ({ page }, use) => use(new AddEmployeePage(page)),
  leavePage: async ({ page }, use) => use(new LeavePage(page)),
  timePage: async ({ page }, use) => use(new TimePage(page)),
  recruitmentPage: async ({ page }, use) => use(new RecruitmentPage(page)),
  myInfoPage: async ({ page }, use) => use(new MyInfoPage(page)),
  performancePage: async ({ page }, use) => use(new PerformancePage(page)),
  directoryPage: async ({ page }, use) => use(new DirectoryPage(page)),
  claimPage: async ({ page }, use) => use(new ClaimPage(page)),
  buzzPage: async ({ page }, use) => use(new BuzzPage(page)),
  sideNav: async ({ page }, use) => use(new SideNav(page)),
});

export { expect };
