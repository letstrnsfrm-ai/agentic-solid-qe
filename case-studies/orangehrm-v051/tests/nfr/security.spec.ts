import { test, expect } from '@fixtures/app.fixture';
import { Wave4DataBuilder } from '@data/wave4.builder';

test.describe('OrangeHRM Security Hygiene Audits [@security @nfr]', () => {
  test('Login screen enforces HTTPS, security headers, and zero mixed content @security @nfr', async ({
    loginPage,
    page,
    securityCollector,
  }) => {
    const policy = Wave4DataBuilder.securityPolicy();
    await test.step('Open Login page', async () => {
      await loginPage.open();
      await expect(loginPage.loginButton).toBeVisible();
    });
    await test.step('Run SecurityHygieneCollector audit on Login screen', async () => {
      const report = await securityCollector.audit(page, policy);
      expect(report.hardFailures, report.summary).toEqual([]);
    });
  });

  test.describe('Authenticated Module Security Hygiene [@security @nfr]', () => {
    test.use({ storageState: '.auth/standard.json' });

    test('Dashboard enforces HttpOnly/Secure session cookie and security headers @security @nfr', async ({
      dashboardPage,
      page,
      securityCollector,
    }) => {
      const policy = Wave4DataBuilder.securityPolicy();
      await test.step('Open Dashboard as authenticated Admin', async () => {
        await dashboardPage.open();
        await expect(dashboardPage.topbar.pageTitleHeading).toBeVisible();
      });
      await test.step('Audit Dashboard cookies, headers, and mixed content', async () => {
        const report = await securityCollector.audit(page, policy);
        expect(report.cookiesChecked).toBeGreaterThan(0);
        expect(report.hardFailures, report.summary).toEqual([]);
      });
    });

    test('PIM Employee List enforces security hygiene baseline @security @nfr', async ({
      pimPage,
      page,
      securityCollector,
    }) => {
      const policy = Wave4DataBuilder.securityPolicy();
      await test.step('Open PIM Employee List', async () => {
        await pimPage.openEmployeeList();
        await expect(pimPage.employeeInfoHeading).toBeVisible();
      });
      await test.step('Audit PIM security hygiene', async () => {
        const report = await securityCollector.audit(page, policy);
        expect(report.hardFailures, report.summary).toEqual([]);
      });
    });

    test('Admin Lookups enforces security hygiene baseline @security @nfr', async ({
      adminLookupsPage,
      page,
      securityCollector,
    }) => {
      const policy = Wave4DataBuilder.securityPolicy();
      await test.step('Open Admin Job Titles', async () => {
        await adminLookupsPage.openJobTitles();
        await expect(adminLookupsPage.mainHeading).toBeVisible();
      });
      await test.step('Audit Admin security hygiene', async () => {
        const report = await securityCollector.audit(page, policy);
        expect(report.hardFailures, report.summary).toEqual([]);
      });
    });
  });
});
