import { test, expect } from '@fixtures/app.fixture';
import { Wave4DataBuilder } from '@data/wave4.builder';

test.describe('OrangeHRM Web Vitals Performance Budgets [@perf @nfr]', () => {
  test('Login screen satisfies Web Vitals performance budget @perf @nfr', async ({
    loginPage,
    page,
    perfCollector,
  }) => {
    const policy = Wave4DataBuilder.publicDemoPerfPolicy();
    await test.step('Open Login screen', async () => {
      await loginPage.open();
      await expect(loginPage.loginButton).toBeVisible();
    });
    await test.step('Audit Web Vitals via PerformanceCollector', async () => {
      const report = await perfCollector.audit(page, policy);
      expect(report.hardFailures, report.summary).toEqual([]);
    });
  });

  test.describe('Authenticated Module Performance [@perf @nfr]', () => {
    test.use({ storageState: '.auth/standard.json' });

    test('Dashboard satisfies Web Vitals performance budget @perf @nfr', async ({
      dashboardPage,
      page,
      perfCollector,
    }) => {
      const policy = Wave4DataBuilder.publicDemoPerfPolicy();
      await test.step('Open Dashboard', async () => {
        await dashboardPage.open();
        await expect(dashboardPage.topbar.pageTitleHeading).toBeVisible();
      });
      await test.step('Audit Dashboard Web Vitals', async () => {
        const report = await perfCollector.audit(page, policy);
        expect(report.hardFailures, report.summary).toEqual([]);
      });
    });

    test('PIM Employee List satisfies Web Vitals performance budget @perf @nfr', async ({
      pimPage,
      page,
      perfCollector,
    }) => {
      const policy = Wave4DataBuilder.publicDemoPerfPolicy();
      await test.step('Open PIM Employee List', async () => {
        await pimPage.openEmployeeList();
        await expect(pimPage.employeeInfoHeading).toBeVisible();
      });
      await test.step('Audit PIM Web Vitals', async () => {
        const report = await perfCollector.audit(page, policy);
        expect(report.hardFailures, report.summary).toEqual([]);
      });
    });

    test('Leave List satisfies Web Vitals performance budget @perf @nfr', async ({
      leavePage,
      page,
      perfCollector,
    }) => {
      const policy = Wave4DataBuilder.publicDemoPerfPolicy();
      await test.step('Open Leave List', async () => {
        await leavePage.openLeaveList();
        await expect(leavePage.mainHeading).toBeVisible();
      });
      await test.step('Audit Leave Web Vitals', async () => {
        const report = await perfCollector.audit(page, policy);
        expect(report.hardFailures, report.summary).toEqual([]);
      });
    });

    test('Recruitment Candidates satisfies Web Vitals performance budget @perf @nfr', async ({
      recruitmentPage,
      page,
      perfCollector,
    }) => {
      const policy = Wave4DataBuilder.publicDemoPerfPolicy();
      await test.step('Open Recruitment Candidates', async () => {
        await recruitmentPage.openCandidates();
        await expect(recruitmentPage.filterHeading).toBeVisible();
      });
      await test.step('Audit Recruitment Web Vitals', async () => {
        const report = await perfCollector.audit(page, policy);
        expect(report.hardFailures, report.summary).toEqual([]);
      });
    });
  });
});
