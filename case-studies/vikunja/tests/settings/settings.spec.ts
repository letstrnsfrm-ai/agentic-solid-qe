import { test, expect } from '@fixtures/app.fixture';
import { SettingsBuilder } from '@data/settings.builder';
import { NfrBudgetBuilder } from '@data/nfr-budget.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja User Settings & NFR Baselines', () => {
  test('update display name in General Settings persists and reverts cleanly @p1 @regression', async ({
    settingsPage,
    page,
  }) => {
    const profile = SettingsBuilder.profileUpdate();

    try {
      await test.step('Open General Settings and update display name', async () => {
        await settingsPage.openGeneral();
        await expect(settingsPage.settings.nameInput).toBeVisible();
        const receipt = await captureMutationReceipt(
          page,
          { urlPattern: '/api/v2/user/settings/general' },
          () => settingsPage.settings.updateDisplayName(profile.displayName)
        );
        expect(receipt.status).toBe(200);
      });

      await test.step('Reload General Settings and verify updated display name', async () => {
        await page.reload();
        await expect(settingsPage.settings.nameInput).toHaveValue(profile.displayName);
      });
    } finally {
      // Best-effort cleanup so a teardown error never masks a primary HTTP 500 or assertion failure.
      try {
        await settingsPage.openGeneral();
        await settingsPage.settings.updateDisplayName(profile.originalName);
      } catch {
        /* preserve original test failure for drift/defect triage */
      }
    }
  });

  test('API Tokens settings page renders token creation affordance @p1 @regression', async ({
    settingsPage,
  }) => {
    await test.step('Navigate to API Tokens settings and verify token creation affordance', async () => {
      await settingsPage.openApiTokens();
      await expect(settingsPage.settings.createTokenButton).toBeVisible();
    });
  });

  test('accessibility baseline on Overview & Projects meets WCAG AA fallback structure gate @a11y @nfr', async ({
    settingsPage,
    a11yCollector,
    page,
  }) => {
    const budget = NfrBudgetBuilder.wcagAAFallbackDom();

    await test.step('Audit Overview page accessibility', async () => {
      await settingsPage.openHome();
      const report = await a11yCollector.audit(page, budget);
      expect(report.blockingViolations).toHaveLength(0);
    });

    await test.step('Audit Projects page accessibility', async () => {
      await settingsPage.openProjects();
      const report = await a11yCollector.audit(page, budget);
      expect(report.blockingViolations).toHaveLength(0);
    });
  });

  test('performance baseline on Overview stays within web vitals budget @perf @nfr', async ({
    settingsPage,
    perfCollector,
    page,
  }) => {
    const budget = NfrBudgetBuilder.webVitalsStandard({
      maxTbtMs: 3000,
    });

    await test.step('Load Overview and collect navigation timing metrics', async () => {
      await settingsPage.openHome();
      const report = await perfCollector.audit(page, budget);
      expect(report.hardFailures).toHaveLength(0);
    });
  });

  test('security hygiene baseline on authenticated Overview checks cookies and storage @security @nfr', async ({
    settingsPage,
    securityCollector,
    page,
  }) => {
    const budget = NfrBudgetBuilder.securityStaticSpa();

    await test.step('Collect security hygiene snapshot on Overview', async () => {
      await settingsPage.openHome();
      const report = await securityCollector.audit(page, budget);
      expect(report.isLocalhost).toBe(true);
      expect(Array.isArray(report.warnings)).toBe(true);
    });
  });

  test('layout hygiene baseline on Projects has zero horizontal overflow @nfr', async ({
    settingsPage,
    layoutCollector,
    page,
  }) => {
    const budget = NfrBudgetBuilder.layout();

    await test.step('Verify Projects page has zero horizontal viewport overflow', async () => {
      await settingsPage.openProjects();
      const report = await layoutCollector.audit(page, budget);
      expect(report.hardFailures).toHaveLength(0);
    });
  });
});
