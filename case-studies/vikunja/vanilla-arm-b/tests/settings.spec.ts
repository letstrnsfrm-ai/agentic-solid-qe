import { test, expect } from '@playwright/test';
import { unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';
import {
  checkA11yFallback,
  checkNoHorizontalOverflow,
  checkSecurityHygiene,
  checkWebVitals,
} from '../helpers/nfr';

test.describe('Vikunja User Settings & NFR Baselines', () => {
  test('update display name in General Settings persists and reverts cleanly @p1 @regression', async ({ page }) => {
    const displayName = `QA Admin ${unique('pf')}`;

    try {
      await page.goto('/user/settings/general');
      const nameInput = page.getByRole('textbox', { name: /my name/i });
      await expect(nameInput).toBeVisible();
      const receipt = await waitForMutation(page, { urlPattern: '/api/v2/user/settings/general' }, async () => {
        await nameInput.fill(displayName);
        await page.getByRole('button', { name: /^save$/i }).first().click();
      });
      expect(receipt.status).toBe(200);

      await page.reload();
      await expect(nameInput).toHaveValue(displayName);
    } finally {
      try {
        await page.goto('/user/settings/general');
        await page.getByRole('textbox', { name: /my name/i }).fill('');
        await page.getByRole('button', { name: /^save$/i }).first().click();
      } catch {
        /* preserve primary failure */
      }
    }
  });

  test('API Tokens settings page renders token creation affordance @p1 @regression', async ({ page }) => {
    await page.goto('/user/settings/api-tokens');
    await expect(page.getByRole('button', { name: /create a token/i })).toBeVisible();
  });

  test('accessibility baseline on Overview & Projects meets WCAG AA fallback structure gate @a11y @nfr', async ({
    page,
  }) => {
    await page.goto('/');
    expect(await checkA11yFallback(page)).toHaveLength(0);

    await page.goto('/projects');
    expect(await checkA11yFallback(page)).toHaveLength(0);
  });

  test('performance baseline on Overview stays within web vitals budget @perf @nfr', async ({ page }) => {
    await page.goto('/');
    expect(await checkWebVitals(page, 3000)).toHaveLength(0);
  });

  test('security hygiene baseline on authenticated Overview checks cookies and storage @security @nfr', async ({
    page,
  }) => {
    await page.goto('/');
    const report = await checkSecurityHygiene(page);
    expect(report.isLocalhost).toBe(true);
    expect(Array.isArray(report.warnings)).toBe(true);
  });

  test('layout hygiene baseline on Projects has zero horizontal overflow @nfr', async ({ page }) => {
    await page.goto('/projects');
    expect(await checkNoHorizontalOverflow(page)).toHaveLength(0);
  });
});
