import { restoreCheckpoint } from '@shared/ui/explore-handshake';
import { test, expect } from '@fixtures/app.fixture';
import { PimEmployeesP0DataBuilder } from '@data/pim-employees-p0-data.builder';

test.describe("Admin opens PIM Employee List and navigates to Add Employee [@p0 @smoke] (Compiled from Session Tape: pim-employees-p0)", () => {
  test("Admin opens PIM Employee List and navigates to Add Employee @p0 @smoke", async ({ pimEmployeesP0Page, context, page }) => {
    const persona = PimEmployeesP0DataBuilder.standard();
    void persona;
    test.info().annotations.push({ type: 'resumesFrom', description: "admin-dashboard (checkpoint-state)" });
    await test.step("Restore Point-A checkpoint state (admin-dashboard)", async () => {
      const checkpointVars = await restoreCheckpoint(context, page, ".exploratory/checkpoints/admin-dashboard.json");
      void checkpointVars;
    });

    await test.step("Navigate from PIM Employee List to Add Employee form", async () => {
      await pimEmployeesP0Page.open("/web/index.php/pim/viewPimModule");
      await expect(pimEmployeesP0Page.viewEmployeeListSection.employeeInformationHeading).toBeVisible();
      await pimEmployeesP0Page.viewEmployeeListSection.addEmployeeLink.click();
      await expect(pimEmployeesP0Page.viewEmployeeListSection.root.page()).toHaveURL(new RegExp("/web/index\\.php/pim/addEmployee"));
      await expect(pimEmployeesP0Page.viewEmployeeListSection.root).toContainText(String(PimEmployeesP0DataBuilder.standard().expectedMessage));
    });
  });
});
