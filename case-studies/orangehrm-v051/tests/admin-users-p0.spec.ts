import { restoreCheckpoint } from '@shared/ui/explore-handshake';
import { test, expect } from '@fixtures/app.fixture';
import { AdminUsersP0DataBuilder } from '@data/admin-users-p0-data.builder';

test.describe("Admin searches System Users by username Admin [@p0 @smoke] (Compiled from Session Tape: admin-users-p0)", () => {
  test("Admin searches System Users by username Admin @p0 @smoke", async ({ adminUsersP0Page, context, page }) => {
    const persona = AdminUsersP0DataBuilder.standard();
    void persona;
    test.info().annotations.push({ type: 'resumesFrom', description: "admin-dashboard (checkpoint-state)" });
    await test.step("Restore Point-A checkpoint state (admin-dashboard)", async () => {
      const checkpointVars = await restoreCheckpoint(context, page, ".exploratory/checkpoints/admin-dashboard.json");
      void checkpointVars;
    });

    await test.step("Search System Users by username Admin", async () => {
      await adminUsersP0Page.open("/web/index.php/admin/viewAdminModule");
      await adminUsersP0Page.viewSystemUsersSection.textbox2.fill(String(AdminUsersP0DataBuilder.standard().field));
      await expect(adminUsersP0Page.viewSystemUsersSection.systemUsersHeading).toBeVisible();
      await adminUsersP0Page.viewSystemUsersSection.searchButton.click();
      await expect(adminUsersP0Page.viewSystemUsersSection.root.page()).toHaveURL(new RegExp("/web/index\\.php/admin/viewSystemUsers"));
      await expect(adminUsersP0Page.viewSystemUsersSection.root).toContainText(String(AdminUsersP0DataBuilder.standard().expectedMessage));
    });
  });
});
