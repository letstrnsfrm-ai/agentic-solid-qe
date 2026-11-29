import { restoreCheckpoint } from '@shared/ui/explore-handshake';
import { test, expect } from '@fixtures/app.fixture';
import { DashboardWidgetsP0DataBuilder } from '@data/dashboard-widgets-p0-data.builder';

test.describe("Authenticated Admin sees Dashboard heading and Quick Launch widgets [@p0 @smoke] (Compiled from Session Tape: dashboard-widgets-p0)", () => {
  test("Authenticated Admin sees Dashboard heading and Quick Launch widgets @p0 @smoke", async ({ dashboardWidgetsP0Page, context, page }) => {
    const persona = DashboardWidgetsP0DataBuilder.standard();
    void persona;
    test.info().annotations.push({ type: 'resumesFrom', description: "admin-dashboard (checkpoint-state)" });
    await test.step("Restore Point-A checkpoint state (admin-dashboard)", async () => {
      const checkpointVars = await restoreCheckpoint(context, page, ".exploratory/checkpoints/admin-dashboard.json");
      void checkpointVars;
    });

    await test.step("Navigate to target application route", async () => {
      await dashboardWidgetsP0Page.open("/web/index.php/dashboard/index");
    });

    await test.step("Verify Dashboard heading and Quick Launch actions", async () => {
      await expect(dashboardWidgetsP0Page.indexSection.dashboardHeading).toBeVisible();
      await expect(dashboardWidgetsP0Page.indexSection.assignLeaveButton).toBeVisible();
      await expect(dashboardWidgetsP0Page.indexSection.leaveListButton).toBeVisible();
      await expect(dashboardWidgetsP0Page.indexSection.timesheetsButton).toBeVisible();
    });

    await test.step("Verify navigation outcome", async () => {
      await expect(dashboardWidgetsP0Page.mainSection.root.page()).toHaveURL(new RegExp("/web/index\\.php/dashboard/index"));
    });

    await test.step("Verify expected message", async () => {
      await expect(dashboardWidgetsP0Page.mainSection.root).toContainText(String(DashboardWidgetsP0DataBuilder.standard().expectedMessage));
    });
  });
});
