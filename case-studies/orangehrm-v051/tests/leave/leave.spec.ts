import { test, expect } from '@fixtures/app.fixture';
import { Wave2DataBuilder } from '@data/wave2.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Leave Module [@smoke @regression]', () => {
  test('Leave List renders filter heading, date range inputs, and action controls @p0 @smoke', async ({ leavePage }) => {
    const data = Wave2DataBuilder.leave();
    await test.step('Open Leave List view', async () => {
      await leavePage.openLeaveList();
    });
    await test.step('Verify Leave topbar, Leave List heading, and date inputs', async () => {
      await expect(leavePage.topbar.pageTitleHeading).toContainText(data.topbarTitle);
      await expect(leavePage.mainHeading).toContainText(data.leaveListHeading);
      await expect(leavePage.dateInputs).toHaveCount(2);
      await expect(leavePage.searchButton).toBeVisible();
    });
  });

  test('My Leave view renders My Leave List heading and Reset control @smoke @regression', async ({ leavePage }) => {
    const data = Wave2DataBuilder.leave();
    await test.step('Open My Leave List view', async () => {
      await leavePage.openMyLeave();
    });
    await test.step('Verify My Leave List heading and Reset control', async () => {
      await expect(leavePage.mainHeading).toContainText(data.myLeaveHeading);
      await expect(leavePage.resetButton).toBeVisible();
    });
  });

  test('Apply Leave view displays Apply Leave heading @regression', async ({ leavePage }) => {
    const data = Wave2DataBuilder.leave();
    await test.step('Open Apply Leave page', async () => {
      await leavePage.openApplyLeave();
    });
    await test.step('Verify Apply Leave heading is visible', async () => {
      await expect(leavePage.mainHeading).toContainText(data.applyHeading);
    });
  });

  test('Assign Leave form shows Required validation errors when submitted empty @regression', async ({ leavePage }) => {
    const data = Wave2DataBuilder.leave();
    await test.step('Open Assign Leave and submit empty form', async () => {
      await leavePage.openAssignLeave();
      await expect(leavePage.mainHeading).toContainText(data.assignHeading);
      await leavePage.assignButton.click();
    });
    await test.step('Verify Required validation messages appear on mandatory fields', async () => {
      await expect(leavePage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('Entitlements topbar menu reveals all three entitlement sub-items @regression', async ({ leavePage, page }) => {
    const data = Wave2DataBuilder.leave();
    await test.step('Open Leave List and expand Entitlements menu', async () => {
      await leavePage.openLeaveList();
      await leavePage.entitlementsMenu.click();
    });
    await test.step('Verify Add, Employee, and My Entitlements menu items are visible', async () => {
      for (const item of data.entitlementsItems) {
        await expect(page.getByRole('menuitem', { name: item, exact: true })).toBeVisible();
      }
    });
  });

  test('Leave List Reset action keeps page responsive on Leave List @regression', async ({ leavePage }) => {
    const data = Wave2DataBuilder.leave();
    await test.step('Open Leave List and reset filters', async () => {
      await leavePage.openLeaveList();
      await leavePage.resetButton.click();
    });
    await test.step('Verify Leave List heading remains visible after reset', async () => {
      await expect(leavePage.mainHeading).toContainText(data.leaveListHeading);
    });
  });
});
