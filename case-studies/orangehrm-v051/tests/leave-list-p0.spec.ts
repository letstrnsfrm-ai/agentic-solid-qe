import { test, expect } from '@fixtures/app.fixture';
import { LeaveListP0DataBuilder } from '@data/leave-list-p0-data.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe("Admin opens Leave List and navigates to My Leave [@p0 @smoke] (Compiled from Session Tape: leave-list-p0)", () => {
  test("Admin opens Leave List and navigates to My Leave @p0 @smoke", async ({ leaveListP0Page }) => {
    const persona = LeaveListP0DataBuilder.standard();
    void persona;
    await test.step("Verify Leave List and open My Leave", async () => {
      await leaveListP0Page.open("/web/index.php/leave/viewLeaveModule");
      await expect(leaveListP0Page.viewLeaveListSection.leaveListHeading).toBeVisible();
      await leaveListP0Page.viewLeaveListSection.myLeaveLink.click();
      await expect(leaveListP0Page.viewLeaveListSection.root.page()).toHaveURL(new RegExp("/web/index\\.php/leave/viewMyLeaveList"));
      await expect(leaveListP0Page.viewLeaveListSection.root).toContainText(String(LeaveListP0DataBuilder.standard().expectedMessage));
    });
  });
});
