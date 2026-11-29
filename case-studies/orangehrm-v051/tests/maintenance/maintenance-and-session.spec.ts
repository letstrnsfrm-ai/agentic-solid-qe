import { test, expect } from '@fixtures/app.fixture';
import { Wave5DataBuilder } from '@data/wave5.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Maintenance Gate & Support [@smoke @regression]', () => {
  test('Maintenance module prompts for Administrator Access password @p0 @smoke', async ({ maintenancePage }) => {
    const data = Wave5DataBuilder.maintenance();
    await test.step('Open Maintenance module', async () => {
      await maintenancePage.openMaintenance();
    });
    await test.step('Verify Administrator Access gate heading and password input', async () => {
      await expect(maintenancePage.heading).toContainText(data.gateHeading);
      await expect(maintenancePage.passwordInput).toBeVisible();
    });
  });

  test('Maintenance gate shows Required validation when confirmed empty @regression', async ({ maintenancePage }) => {
    const data = Wave5DataBuilder.maintenance();
    await test.step('Open Maintenance gate and confirm without password', async () => {
      await maintenancePage.openMaintenance();
      await maintenancePage.confirmButton.click();
    });
    await test.step('Verify Required validation error appears', async () => {
      await expect(maintenancePage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('Maintenance gate rejects invalid password with Invalid credentials alert @regression', async ({
    maintenancePage,
  }) => {
    const data = Wave5DataBuilder.maintenance();
    await test.step('Submit invalid password to Maintenance Administrator Access gate', async () => {
      await maintenancePage.openMaintenance();
      await maintenancePage.passwordInput.fill(data.invalidPasswordSentinel);
      await maintenancePage.confirmButton.click();
    });
    await test.step('Verify Invalid credentials error alert is shown', async () => {
      await expect(maintenancePage.errorAlert).toContainText(data.invalidPasswordError);
    });
  });

  test('Maintenance gate Cancel returns user to Dashboard @regression', async ({ maintenancePage, page }) => {
    const data = Wave5DataBuilder.maintenance();
    await test.step('Open Maintenance gate and cancel access prompt', async () => {
      await maintenancePage.openMaintenance();
      await maintenancePage.cancelButton.click();
    });
    await test.step('Verify navigation returns to Dashboard', async () => {
      await expect(page).toHaveURL(data.dashboardRouteRe);
    });
  });

  test('Help Support view renders Getting Started with OrangeHRM guide @regression', async ({ maintenancePage }) => {
    const data = Wave5DataBuilder.maintenance();
    await test.step('Open Support help page', async () => {
      await maintenancePage.openSupport();
    });
    await test.step('Verify Getting Started heading is visible', async () => {
      await expect(maintenancePage.supportTitle).toContainText(data.supportHeading);
    });
  });
});
