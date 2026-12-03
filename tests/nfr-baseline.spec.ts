import { test, expect } from '@fixtures/app.fixture';
import { NfrBudgetBuilder } from '@data/nfr-budget.builder';
import { UserBuilder } from '@data/user.builder';

test.describe('Swag Labs Non-Functional Quality Baseline [@nfr @a11y @perf @security]', () => {
  test('Authenticated catalog view meets WCAG AA accessibility baseline @nfr @a11y', async ({
    page,
    loginPage,
    a11yCollector,
  }) => {
    const standardUser = UserBuilder.standardUser();

    await test.step('Authenticate as standard customer and open product catalog', async () => {
      await loginPage.open();
      await loginPage.loginAs(standardUser);
    });

    await test.step('Audit accessibility compliance on authenticated catalog view', async () => {
      const report = await a11yCollector.audit(page, NfrBudgetBuilder.wcagAAFallbackDom());
      for (const warning of report.warnings) {
        test.info().annotations.push({
          type: 'a11y-warning',
          description: `${warning.id} (${warning.impact}): ${warning.help}`,
        });
      }
      expect(report.blockingViolations, report.summary).toEqual([]);
    });
  });

  test('Authenticated catalog view stays within Web Vitals and resource budgets @nfr @perf', async ({
    page,
    loginPage,
    perfCollector,
  }) => {
    const standardUser = UserBuilder.standardUser();

    await test.step('Authenticate as standard customer and load product catalog', async () => {
      await loginPage.open();
      await loginPage.loginAs(standardUser);
    });

    await test.step('Verify Web Vitals and resource transfer budgets', async () => {
      const report = await perfCollector.audit(page, NfrBudgetBuilder.webVitalsStandard());
      for (const warning of report.softWarnings) {
        test.info().annotations.push({
          type: 'perf-warning',
          description: warning.message,
        });
      }
      expect(report.hardFailures, report.summary).toEqual([]);
    });
  });

  test('Authenticated session satisfies security hygiene baseline @nfr @security', async ({
    page,
    loginPage,
    securityCollector,
  }) => {
    const standardUser = UserBuilder.standardUser();

    await test.step('Authenticate as standard customer and establish session', async () => {
      await loginPage.open();
      await loginPage.loginAs(standardUser);
    });

    await test.step('Audit transport headers, cookie flags, and browser storage hygiene', async () => {
      // Swag Labs (saucedemo.com) is a static client-side demo SPA; downgrade server
      // headers to warnings while enforcing mixed-content and storage-secret hygiene.
      const report = await securityCollector.audit(page, NfrBudgetBuilder.securityStaticSpa());
      for (const warning of report.warnings) {
        test.info().annotations.push({
          type: 'security-warning',
          description: `${warning.rule}: ${warning.message}`,
        });
      }
      expect(report.hardFailures, report.summary).toEqual([]);
    });
  });

  test('Authenticated catalog view maintains responsive layout and intact imagery @nfr @layout', async ({
    page,
    loginPage,
    layoutCollector,
  }) => {
    const standardUser = UserBuilder.standardUser();

    await test.step('Authenticate as standard customer and render product catalog', async () => {
      await loginPage.open();
      await loginPage.loginAs(standardUser);
    });

    await test.step('Verify horizontal layout bounds and visible product imagery', async () => {
      const report = await layoutCollector.audit(page, NfrBudgetBuilder.layout());
      for (const warning of report.warnings) {
        test.info().annotations.push({
          type: 'layout-warning',
          description: warning.message,
        });
      }
      expect(report.hardFailures, report.summary).toEqual([]);
    });
  });
});
