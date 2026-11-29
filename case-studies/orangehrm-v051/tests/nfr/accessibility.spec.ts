import { test, expect } from '@fixtures/app.fixture';
import { Wave4DataBuilder } from '@data/wave4.builder';

test.describe('OrangeHRM Accessibility Audits [@a11y @nfr]', () => {
  test('Login screen passes WCAG AA fallback DOM accessibility baseline @a11y @nfr', async ({
    loginPage,
    page,
    a11yCollector,
  }) => {
    const policy = Wave4DataBuilder.a11yPolicy();
    await test.step('Open Login page', async () => {
      await loginPage.open();
      await expect(loginPage.loginButton).toBeVisible();
    });
    await test.step('Run AccessibilityCollector audit and verify zero blocking violations', async () => {
      const report = await a11yCollector.audit(page, policy);
      expect(report.blockingViolations, report.summary).toEqual([]);
    });
  });

  test.describe('Authenticated Module Accessibility [@a11y @nfr]', () => {
    test.use({ storageState: '.auth/standard.json' });

    test('Dashboard passes WCAG AA fallback DOM accessibility baseline @a11y @nfr', async ({
      dashboardPage,
      page,
      a11yCollector,
    }) => {
      const policy = Wave4DataBuilder.a11yPolicy();
      await test.step('Open Dashboard', async () => {
        await dashboardPage.open();
        await expect(dashboardPage.topbar.pageTitleHeading).toBeVisible();
      });
      await test.step('Audit Dashboard accessibility and verify zero blocking violations', async () => {
        const report = await a11yCollector.audit(page, policy);
        expect(report.blockingViolations, report.summary).toEqual([]);
      });
    });

    test('PIM Employee List passes WCAG AA fallback DOM accessibility baseline @a11y @nfr', async ({
      pimPage,
      page,
      a11yCollector,
    }) => {
      const policy = Wave4DataBuilder.a11yPolicy();
      await test.step('Open PIM Employee List', async () => {
        await pimPage.openEmployeeList();
        await expect(pimPage.employeeInfoHeading).toBeVisible();
      });
      await test.step('Audit PIM accessibility and verify zero blocking violations', async () => {
        const report = await a11yCollector.audit(page, policy);
        expect(report.blockingViolations, report.summary).toEqual([]);
      });
    });

    test('Leave List passes WCAG AA fallback DOM accessibility baseline @a11y @nfr', async ({
      leavePage,
      page,
      a11yCollector,
    }) => {
      const policy = Wave4DataBuilder.a11yPolicy();
      await test.step('Open Leave List', async () => {
        await leavePage.openLeaveList();
        await expect(leavePage.mainHeading).toBeVisible();
      });
      await test.step('Audit Leave accessibility and verify zero blocking violations', async () => {
        const report = await a11yCollector.audit(page, policy);
        expect(report.blockingViolations, report.summary).toEqual([]);
      });
    });

    test('Recruitment Candidates passes WCAG AA fallback DOM accessibility baseline @a11y @nfr', async ({
      recruitmentPage,
      page,
      a11yCollector,
    }) => {
      const policy = Wave4DataBuilder.a11yPolicy();
      await test.step('Open Recruitment Candidates', async () => {
        await recruitmentPage.openCandidates();
        await expect(recruitmentPage.filterHeading).toBeVisible();
      });
      await test.step('Audit Recruitment accessibility and verify zero blocking violations', async () => {
        const report = await a11yCollector.audit(page, policy);
        expect(report.blockingViolations, report.summary).toEqual([]);
      });
    });
  });
});
